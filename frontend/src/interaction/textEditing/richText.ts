import type { CanvasText, TextStyleRun } from "@common/shapes/CanvasText";

type Style = Omit<TextStyleRun, "start" | "end">;

export function allTextHasStyle(
    object: CanvasText,
    content: { text: string; runs: TextStyleRun[] },
    key: "fontWeight" | "fontStyle" | "textDecoration",
    isActive: (value: CanvasText["fontWeight"] | CanvasText["fontStyle"] | CanvasText["textDecoration"]) => boolean,
    start = 0,
    end = content.text.length,
): boolean {
    if (start === end) return isActive(object[key]);
    for (let index = start; index < end; index++) {
        const run = content.runs.find(item => item.start <= index && index < item.end);
        if (!isActive(run?.[key] ?? object[key])) return false;
    }
    return true;
}

export function uniformTextStyle<K extends keyof Style>(
    object: CanvasText,
    content: { text: string; runs: TextStyleRun[] },
    key: K,
    start = 0,
    end = content.text.length,
): Style[K] {
    if (start === end) return object[key];
    const first = content.runs.find(item => item.start <= start && start < item.end)?.[key] ?? object[key];
    for (let index = start + 1; index < end; index++) {
        const run = content.runs.find(item => item.start <= index && index < item.end);
        if ((run?.[key] ?? object[key]) !== first) return undefined;
    }
    return first;
}

const STYLE_KEYS: (keyof Style)[] = [
    "fill", "fontFamily", "fontSize", "fontWeight", "fontStyle", "textDecoration",
];

function sameStyle(left: Style, right: Style): boolean {
    return STYLE_KEYS.every(key => left[key] === right[key]);
}

export function applyTextStyle(
    content: { text: string; runs: TextStyleRun[] },
    style: Style,
    start = 0,
    end = content.text.length,
    entireText = false,
): TextStyleRun[] {
    const runs: TextStyleRun[] = [];
    for (let index = 0; index < content.text.length; index++) {
        const existing = content.runs.find(run => run.start <= index && index < run.end);
        const next: Style = existing ? { ...existing } : {};
        delete (next as Partial<TextStyleRun>).start;
        delete (next as Partial<TextStyleRun>).end;
        for (const key of STYLE_KEYS) {
            if (style[key] === undefined) continue;
            if (entireText) delete next[key];
            else if (start <= index && index < end) {
                // Every style key has its own type; assigning through the shared
                // key union is safe after the undefined check above.
                Object.assign(next, { [key]: style[key] });
            }
        }
        if (!Object.keys(next).length) continue;
        const previous = runs.at(-1);
        if (previous?.end === index && sameStyle(previous, next)) previous.end = index + 1;
        else runs.push({ start: index, end: index + 1, ...next });
    }
    return runs;
}

function styledSpan(value: string, style: Style): Node {
    if (!Object.keys(style).length) return document.createTextNode(value);
    const span = document.createElement("span");
    span.textContent = value;
    if (style.fill) { span.style.color = style.fill; span.dataset.fill = style.fill; }
    if (style.fontFamily) { span.style.fontFamily = style.fontFamily; span.dataset.fontFamily = style.fontFamily; }
    if (style.fontSize) { span.style.fontSize = `${style.fontSize}px`; span.dataset.fontSize = String(style.fontSize); }
    if (style.fontWeight) { span.style.fontWeight = String(style.fontWeight); span.dataset.fontWeight = String(style.fontWeight); }
    if (style.fontStyle) { span.style.fontStyle = style.fontStyle; span.dataset.fontStyle = style.fontStyle; }
    if (style.textDecoration) {
        span.style.textDecoration = style.textDecoration;
        span.dataset.textDecoration = style.textDecoration;
    }
    return span;
}

export function fillRichTextEditor(element: HTMLElement, object: CanvasText): void {
    element.replaceChildren();
    const append = (value: string, style: Style) => {
        if (!value) return;
        const node = styledSpan(value, style);
        if (object.textDecoration === "underline" && style.textDecoration === undefined) {
            // Text decoration on the editor root would continue through a child
            // with "none", so draw the base underline on each flat segment.
            const span = node instanceof HTMLElement ? node : document.createElement("span");
            if (node !== span) span.appendChild(node);
            span.style.textDecoration = "underline";
            element.appendChild(span);
        } else element.appendChild(node);
    };
    let offset = 0;
    for (const run of object.runs ?? []) {
        if (run.start > offset) append(object.text.slice(offset, run.start), {});
        const { start, end, ...style } = run;
        append(object.text.slice(start, end), style);
        offset = end;
    }
    if (offset < object.text.length) append(object.text.slice(offset), {});
    if (!object.text.length) element.appendChild(document.createTextNode(""));
}

export function readRichTextEditor(element: HTMLElement): { text: string; runs: TextStyleRun[] } {
    let text = "";
    const runs: TextStyleRun[] = [];
    const append = (value: string, style: Style) => {
        if (!value) return;
        const start = text.length;
        text += value;
        if (!Object.keys(style).length) return;
        const previous = runs.at(-1);
        if (previous?.end === start && previous.fill === style.fill &&
            previous.fontFamily === style.fontFamily && previous.fontSize === style.fontSize &&
            previous.fontWeight === style.fontWeight && previous.fontStyle === style.fontStyle &&
            previous.textDecoration === style.textDecoration) previous.end = text.length;
        else runs.push({ start, end: text.length, ...style });
    };
    const visit = (node: Node, inherited: Style) => {
        if (node.nodeType === Node.TEXT_NODE) {
            append(node.textContent ?? "", inherited);
            return;
        }
        if (!(node instanceof HTMLElement)) return;
        if (node.tagName === "BR") {
            append("\n", inherited);
            return;
        }
        const style: Style = { ...inherited };
        if (node.dataset.fill) style.fill = node.dataset.fill;
        if (node.dataset.fontFamily) style.fontFamily = node.dataset.fontFamily;
        if (node.dataset.fontSize) style.fontSize = Number(node.dataset.fontSize);
        if (node.dataset.fontWeight) style.fontWeight = Number(node.dataset.fontWeight);
        if (node.dataset.fontStyle === "normal" || node.dataset.fontStyle === "italic") {
            style.fontStyle = node.dataset.fontStyle;
        }
        if (node.dataset.textDecoration === "none" || node.dataset.textDecoration === "underline") {
            style.textDecoration = node.dataset.textDecoration;
        }
        for (const child of node.childNodes) visit(child, style);
    };
    for (const child of element.childNodes) visit(child, {});
    return { text, runs };
}

export function textRangeOffsets(element: HTMLElement, range: Range): { start: number; end: number } {
    const before = document.createRange();
    before.selectNodeContents(element);
    before.setEnd(range.startContainer, range.startOffset);
    const start = before.toString().length;
    return { start, end: start + range.toString().length };
}

export function restoreTextRange(element: HTMLElement, start: number, end: number): Range {
    const nodes: Text[] = [];
    const visit = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) nodes.push(node as Text);
        else for (const child of node.childNodes) visit(child);
    };
    visit(element);
    const position = (offset: number): [Node, number] => {
        let remaining = offset;
        for (const node of nodes) {
            if (remaining <= node.length) return [node, remaining];
            remaining -= node.length;
        }
        const last = nodes.at(-1);
        return last ? [last, last.length] : [element, 0];
    };
    const [startNode, startOffset] = position(start);
    const [endNode, endOffset] = position(end);
    const range = document.createRange();
    range.setStart(startNode, startOffset);
    range.setEnd(endNode, endOffset);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    return range;
}
