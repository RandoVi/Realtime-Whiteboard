import type { CanvasText, TextStyleRun } from "@common/shapes/CanvasText";

type Style = Omit<TextStyleRun, "start" | "end">;

export function clearStyleOverrides(element: HTMLElement, style: Style): void {
    for (const span of element.querySelectorAll<HTMLElement>("span")) {
        if (style.fill !== undefined) { delete span.dataset.fill; span.style.removeProperty("color"); }
        if (style.fontFamily !== undefined) { delete span.dataset.fontFamily; span.style.removeProperty("font-family"); }
        if (style.fontSize !== undefined) { delete span.dataset.fontSize; span.style.removeProperty("font-size"); }
        if (style.fontWeight !== undefined) { delete span.dataset.fontWeight; span.style.removeProperty("font-weight"); }
        if (style.fontStyle !== undefined) { delete span.dataset.fontStyle; span.style.removeProperty("font-style"); }
        if (style.textDecoration !== undefined) {
            delete span.dataset.textDecoration;
            span.style.removeProperty("text-decoration");
        }
    }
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
    let offset = 0;
    for (const run of object.runs ?? []) {
        if (run.start > offset) element.appendChild(document.createTextNode(object.text.slice(offset, run.start)));
        const { start, end, ...style } = run;
        element.appendChild(styledSpan(object.text.slice(start, end), style));
        offset = end;
    }
    if (offset < object.text.length) element.appendChild(document.createTextNode(object.text.slice(offset)));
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

export function styleSelectedText(element: HTMLElement, range: Range, style: Style): Range | null {
    if (range.collapsed || !element.contains(range.commonAncestorContainer)) return null;
    const fragment = range.extractContents();
    const wrapper = styledSpan("", style) as HTMLSpanElement;
    wrapper.appendChild(fragment);
    range.insertNode(wrapper);
    const selected = document.createRange();
    selected.selectNodeContents(wrapper);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(selected);
    return selected;
}

export function styleAtSelection(element: HTMLElement, range: Range): Style {
    let node: Node | null = range.startContainer;
    const style: Style = {};
    while (node && node !== element) {
        if (node instanceof HTMLElement) {
            if (style.fill === undefined && node.dataset.fill) style.fill = node.dataset.fill;
            if (style.fontFamily === undefined && node.dataset.fontFamily) {
                style.fontFamily = node.dataset.fontFamily;
            }
            if (style.fontSize === undefined && node.dataset.fontSize) {
                style.fontSize = Number(node.dataset.fontSize);
            }
            if (style.fontWeight === undefined && node.dataset.fontWeight) {
                style.fontWeight = Number(node.dataset.fontWeight);
            }
            if (style.fontStyle === undefined &&
                (node.dataset.fontStyle === "normal" || node.dataset.fontStyle === "italic")) {
                style.fontStyle = node.dataset.fontStyle;
            }
            if (style.textDecoration === undefined &&
                (node.dataset.textDecoration === "none" || node.dataset.textDecoration === "underline")) {
                style.textDecoration = node.dataset.textDecoration;
            }
        }
        node = node.parentNode;
    }
    return style;
}
