
import type { Textbox } from "@common/shapes/Textbox";
import type { CanvasText } from "@common/shapes/CanvasText";
import type { CanvasInteractionContext } from "../CanvasInteractionContext";

import { TEXT_LINE_HEIGHT } from "../../objects/text/textConstants";
import { getMinimumTextSize } from "../../objects/getMinimumTextSize";
import { allTextHasStyle, applyTextStyle, fillRichTextEditor, readRichTextEditor, restoreTextRange, textRangeOffsets, uniformTextStyle } from "./richText";
import "./richTextToolbar.css";

function fontLabel(family: string): string {
    return (family.split(",")[0] ?? family).replace(/^['"]|['"]$/g, "").trim().slice(0, 24);
}

type EditableTextObject = Textbox | CanvasText;

type Args = {
    object: EditableTextObject;
    context: CanvasInteractionContext;
};

export function startTextEditing({
    object,
    context,
}: Args) {
    const {
        canvas,
        cameraRef,
        interactionRef,
        textEditorRef,
        editor,
        requestRender,
        selectObject,
        presence,
    } = context;

    const editorElement = document.createElement("div");
    const toolbar = object.type === "text" ? document.createElement("div") : null;
    let currentObject: EditableTextObject = object;
    let selectedRange: Range | null = null;
    let refreshToolbar: (() => void) | null = null;

    /*
     * ------------------------------------------------
     * Update DOM editor to match current camera.
     * ------------------------------------------------
     */

    const updateEditorPosition = () => {
        const camera = cameraRef.current;

        const screenX =
            currentObject.x * camera.scale +
            camera.offsetX;

        const screenY =
            currentObject.y * camera.scale +
            camera.offsetY;

        const screenWidth =
            currentObject.width * camera.scale;

        editorElement.style.left =
            `${screenX}px`;

        editorElement.style.top =
            `${screenY}px`;

        editorElement.style.width =
            `${screenWidth}px`;

        editorElement.style.fontSize =
            `${currentObject.fontSize * camera.scale}px`;

        editorElement.style.borderRadius =
            currentObject.type === "textbox"
                ? `${6 * camera.scale}px`
                : "0";

        if (currentObject.stroke && currentObject.strokeWidth) {
            editorElement.style.border = `${currentObject.strokeWidth * camera.scale}px solid ${currentObject.stroke}`;
        } else {
            editorElement.style.border = "none";
        }

        editorElement.style.height =
            `${currentObject.height * camera.scale}px`;

        editorElement.style.padding =
            `${12 * camera.scale}px`;

        editorElement.style.display = currentObject.type === "text" && currentObject.runs?.length
            ? "block" : "flex";

        if (currentObject.type === "text" && currentObject.runs?.length) {
            const textHeight = getMinimumTextSize(currentObject, currentObject.width).height - 28;
            editorElement.style.paddingTop =
                `${Math.max(0, (currentObject.height - textHeight) / 2) * camera.scale}px`;
            editorElement.style.display = "block";
        }

        editorElement.style.transform =
            `rotate(${currentObject.rotation}rad)`;

        editorElement.style.transformOrigin =
            "center center";

        if (toolbar) {
            const availableWidth = canvas.parentElement?.clientWidth ?? window.innerWidth;
            toolbar.style.left = `${Math.max(4, Math.min(screenX, availableWidth - toolbar.offsetWidth - 4))}px`;
            toolbar.style.top = `${Math.max(4, screenY - toolbar.offsetHeight - 8)}px`;
            editorElement.querySelectorAll<HTMLElement>("span[data-font-size]").forEach(span => {
                span.style.fontSize = `${Number(span.dataset.fontSize) * camera.scale}px`;
            });
        }
    };

    /*
     * ------------------------------------------------
     * Register active editor.
     * ------------------------------------------------
     */

    textEditorRef.current = {
        element: editorElement,
        update: updateEditorPosition,
    };

    /*
     * ------------------------------------------------
     * Basic editor configuration.
     * ------------------------------------------------
     */

    editorElement.contentEditable = "true";

    editorElement.spellcheck = false;

    if (object.type === "text") fillRichTextEditor(editorElement, object);
    else editorElement.textContent = object.text;

    editorElement.style.position = "absolute";

    editorElement.style.boxSizing = "border-box";

    editorElement.style.margin = "0";

    editorElement.style.border = object.stroke && object.strokeWidth
        ? `${object.strokeWidth * cameraRef.current.scale}px solid ${object.stroke}` : "none";

    editorElement.style.outline = "none";

    editorElement.style.resize = "none";

    /*
     * ------------------------------------------------
     * Background.
     * ------------------------------------------------
     */

    if (object.type === "textbox") {
        editorElement.style.background =
            object.background;
    } else {
        editorElement.style.background = object.background ?? "transparent";
    }

    /*
     * ------------------------------------------------
     * Text styling.
     * ------------------------------------------------
     */

    editorElement.style.color = object.fill;

    editorElement.style.fontFamily =
        object.fontFamily;

    editorElement.style.fontWeight =
        `${object.fontWeight}`;

    if (object.type === "text") editorElement.style.fontStyle = object.fontStyle ?? "normal";
    if (object.type === "text") editorElement.style.textDecoration = "none";

    editorElement.style.lineHeight =
        `${TEXT_LINE_HEIGHT}`;

    /*
     * ------------------------------------------------
     * Textbox and CanvasText alignment.
     * ------------------------------------------------
     */

    editorElement.style.display = object.type === "text" && object.runs?.length ? "block" : "flex";

    editorElement.style.alignItems = "center";

    editorElement.style.justifyContent = "center";

    editorElement.style.textAlign = object.type === "text" && object.textAlign === "left" ? "left" : "center";

    /*
     * ------------------------------------------------
     * Wrapping.
     * ------------------------------------------------
     */

    editorElement.style.whiteSpace = "pre-wrap";

    editorElement.style.overflowWrap = "anywhere";

    editorElement.style.wordBreak = "break-word";

    editorElement.style.overflow = "hidden";

    editorElement.style.zIndex = "1000";

    /*
     * ------------------------------------------------
     * Add editor to canvas parent.
     * ------------------------------------------------
     */

    const parent = canvas.parentElement;

    if (!parent) {
        textEditorRef.current = null;
        return;
    }

    parent.appendChild(editorElement);

    if (toolbar) {
        toolbar.className = "rich-text-toolbar";
        const hint = document.createElement("span");
        hint.className = "rich-text-toolbar-hint";
        hint.textContent = "All text";
        const bold = document.createElement("button");
        bold.type = "button";
        bold.textContent = "B";
        bold.title = "Bold text";
        bold.setAttribute("aria-label", "Bold text");
        bold.style.fontWeight = "700";
        const italic = document.createElement("button");
        italic.type = "button";
        italic.textContent = "I";
        italic.title = "Italic text";
        italic.setAttribute("aria-label", "Italic text");
        italic.style.fontStyle = "italic";
        const underline = document.createElement("button");
        underline.type = "button";
        underline.textContent = "U";
        underline.title = "Underline text";
        underline.setAttribute("aria-label", "Underline text");
        underline.style.textDecoration = "underline";
        const color = document.createElement("input");
        color.type = "color";
        color.title = "Text color";
        color.setAttribute("aria-label", "Text color");
        color.value = object.fill;
        const font = document.createElement("select");
        font.className = "rich-text-toolbar-font";
        font.title = "Text font";
        font.setAttribute("aria-label", "Text font");
        const fonts = ["monospace", "Arial", "Inter", "Georgia", "Verdana", "Times New Roman",
            "Playpen Sans", "Elms Sans", "Story Script", "Kranky"];
        for (const name of fonts) {
            const option = document.createElement("option");
            option.value = name;
            option.textContent = fontLabel(name);
            font.appendChild(option);
        }
        if (!fonts.includes(object.fontFamily)) {
            const option = document.createElement("option");
            option.value = object.fontFamily;
            option.textContent = fontLabel(object.fontFamily);
            font.appendChild(option);
        }
        font.value = object.fontFamily;
        const size = document.createElement("input");
        size.className = "rich-text-toolbar-size";
        size.type = "number";
        size.title = "Text size";
        size.setAttribute("aria-label", "Text size");
        size.min = "1";
        size.max = "256";
        size.value = String(Math.round(object.fontSize));
        const formatting = () => {
            const base = currentObject as CanvasText;
            const content = readRichTextEditor(editorElement);
            if (!selectedRange) return { base, content, start: 0, end: content.text.length };
            return { base, content, ...textRangeOffsets(editorElement, selectedRange) };
        };
        const captureRange = () => {
            const selection = window.getSelection();
            if (selection?.rangeCount) {
                const range = selection.getRangeAt(0);
                if (!editorElement.contains(range.commonAncestorContainer)) return;
                selectedRange = range.collapsed ? null : range.cloneRange();
            }
            hint.textContent = selectedRange ? "Selected text" : "All text";
            const { base, content, start, end } = formatting();
            bold.setAttribute("aria-pressed", String(allTextHasStyle(base, content,
                "fontWeight", value => Number(value) >= 600, start, end)));
            italic.setAttribute("aria-pressed", String(allTextHasStyle(base, content,
                "fontStyle", value => value === "italic", start, end)));
            underline.setAttribute("aria-pressed", String(allTextHasStyle(base, content,
                "textDecoration", value => value === "underline", start, end)));
            const selectedColor = uniformTextStyle(base, content, "fill", start, end) ?? base.fill;
            if (/^#[0-9a-f]{6}$/i.test(selectedColor)) color.value = selectedColor;
            const selectedFont = uniformTextStyle(base, content, "fontFamily", start, end) ?? base.fontFamily;
            if (![...font.options].some(option => option.value === selectedFont)) {
                const option = document.createElement("option");
                option.value = selectedFont;
                option.textContent = fontLabel(selectedFont);
                font.appendChild(option);
            }
            font.value = selectedFont;
            size.value = String(Math.round(uniformTextStyle(base, content, "fontSize", start, end) ?? base.fontSize));
        };
        refreshToolbar = captureRange;
        const apply = (style: { fill?: string; fontFamily?: string; fontSize?: number;
            fontWeight?: number; fontStyle?: "normal" | "italic";
            textDecoration?: "none" | "underline" }) => {
            const { content, start, end } = formatting();
            const entireText = !selectedRange;
            const selection = window.getSelection();
            const activeRange = selection?.rangeCount ? selection.getRangeAt(0) : null;
            const caret = !selectedRange && activeRange && editorElement.contains(activeRange.commonAncestorContainer)
                ? textRangeOffsets(editorElement, activeRange).start : null;
            const runs = applyTextStyle(content, style, start, end, entireText);
            editor.execute({ type: "updateBoardObject", boardObjectId: object.id,
                updates: { text: content.text, runs, ...(entireText ? style : {}) } });
            const latest = editor.getSelectedObject();
            if (latest?.type === "text") {
                currentObject = latest;
                fillRichTextEditor(editorElement, latest);
                editorElement.style.color = latest.fill;
                editorElement.style.fontFamily = latest.fontFamily;
                editorElement.style.fontWeight = String(latest.fontWeight);
                editorElement.style.fontStyle = latest.fontStyle ?? "normal";
                editorElement.style.textDecoration = "none";
                selectedRange = entireText ? null : restoreTextRange(editorElement, start, end);
                if (entireText && caret !== null) restoreTextRange(editorElement, caret, caret);
            }
            updateEditorPosition();
            requestRender();
        };
        toolbar.addEventListener("pointerdown", captureRange);
        editorElement.addEventListener("mouseup", captureRange);
        editorElement.addEventListener("keyup", captureRange);
        bold.addEventListener("click", () => {
            const { base, content, start, end } = formatting();
            const active = allTextHasStyle(base, content, "fontWeight", value => Number(value) >= 600, start, end);
            apply({ fontWeight: active ? 400 : 700 });
            bold.setAttribute("aria-pressed", String(!active));
        });
        italic.addEventListener("click", () => {
            const { base, content, start, end } = formatting();
            const active = allTextHasStyle(base, content, "fontStyle", value => value === "italic", start, end);
            apply({ fontStyle: active ? "normal" : "italic" });
            italic.setAttribute("aria-pressed", String(!active));
        });
        underline.addEventListener("click", () => {
            const { base, content, start, end } = formatting();
            const active = allTextHasStyle(base, content, "textDecoration", value => value === "underline", start, end);
            apply({ textDecoration: active ? "none" : "underline" });
            underline.setAttribute("aria-pressed", String(!active));
        });
        color.addEventListener("input", () => apply({ fill: color.value }));
        font.addEventListener("change", () => apply({ fontFamily: font.value }));
        size.addEventListener("change", () => {
            const value = Number(size.value);
            if (Number.isFinite(value) && value >= 1 && value <= 256) apply({ fontSize: value });
        });
        toolbar.append(hint, bold, italic, underline, color, font, size);
        parent.appendChild(toolbar);
    }

    /*
     * Apply initial camera-dependent styles.
     */

    updateEditorPosition();

    /*
     * ------------------------------------------------
     * Hide normal object preview while editing.
     * ------------------------------------------------
     */

    presence.send({
        type: "objectPreview",
        previewType: "clear",
    });

    interactionRef.current = {
        type: "textEditing",
        objectId: object.id,
    };

    selectObject(object.id);

    requestRender();

    /*
     * ------------------------------------------------
     * Focus editor.
     * ------------------------------------------------
     */

    editorElement.focus();

    /*
     * Select a new object's sample text so typing or pasting replaces it.
     * Existing content keeps the cursor at the end.
     */

    const selection = window.getSelection();

    if (selection) {
        const range = document.createRange();

        range.selectNodeContents(editorElement);

        const isPlaceholder = (object.type === "textbox" && object.text === "Note...") ||
            (object.type === "text" && object.text === "Text...");
        if (!isPlaceholder) range.collapse(false);

        selection.removeAllRanges();

        selection.addRange(range);
    }

    refreshToolbar?.();

    const initialText = object.text;
    const initialWidth = object.width;
    const initialHeight = object.height;

    let finished = false;

    /*
     * ------------------------------------------------
     * Cleanup.
     * ------------------------------------------------
     */

    const cleanup = () => {
        if (finished) {
            return;
        }

        finished = true;

        editorElement.remove();
        toolbar?.remove();

        textEditorRef.current = null;

        interactionRef.current = {
            type: "idle",
        };

        requestAnimationFrame(() => {
            requestRender();
        });
    };

    /*
     * ------------------------------------------------
     * Text input.
     * ------------------------------------------------
     */

    editorElement.addEventListener(
        "input",
        () => {
            const updated = object.type === "text" ? readRichTextEditor(editorElement)
                : { text: editorElement.textContent ?? "", runs: [] };

            editor.execute({
                type: "updateBoardObject",
                boardObjectId: object.id,
                updates: {
                    text: updated.text,
                    ...(object.type === "text" ? { runs: updated.runs } : {}),
                },
            });

            const latest = editor.getSelectedObject();
            if (latest?.type === object.type) currentObject = latest;

            /*
             * The document is already updated synchronously by
             * editor.execute().
             *
             * Render again on the next frame so selection bounds
             * are calculated from the updated CanvasText.
             */
            updateEditorPosition();
            requestAnimationFrame(() => {
                requestRender();
            });
        },
    );

    /*
     * ------------------------------------------------
     * Keyboard handling.
     * ------------------------------------------------
     */

    editorElement.addEventListener(
        "keydown",
        (event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();

                editor.execute({
                    type: "updateBoardObject",
                    boardObjectId: object.id,
                    updates: {
                        text: initialText,
                        ...(object.type === "text" ? {
                            runs: object.runs ?? [],
                            fill: object.fill,
                            fontFamily: object.fontFamily,
                            fontSize: object.fontSize,
                            fontWeight: object.fontWeight,
                            fontStyle: object.fontStyle ?? "normal",
                            textDecoration: object.textDecoration ?? "none",
                        } : {}),
                        width: initialWidth,
                        height: initialHeight,
                    },
                });

                const latest = editor.getSelectedObject();
                if (latest?.type === object.type) currentObject = latest;

                cleanup();

                return;
            }

            if (object.type === "text" && event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                const selection = window.getSelection();
                if (selection?.rangeCount) {
                    const range = selection.getRangeAt(0);
                    range.deleteContents();
                    const newline = document.createTextNode("\n");
                    range.insertNode(newline);
                    range.setStartAfter(newline);
                    range.collapse(true);
                    selection.removeAllRanges();
                    selection.addRange(range);
                    editorElement.dispatchEvent(new Event("input"));
                }
                return;
            }

            /*
             * Prevent whiteboard keyboard shortcuts
             * from receiving text-editing keystrokes.
             */

            event.stopPropagation();
        },
    );

    if (object.type === "text") editorElement.addEventListener("paste", event => {
        event.preventDefault();
        const value = event.clipboardData?.getData("text/plain") ?? "";
        const selection = window.getSelection();
        if (!selection?.rangeCount) return;
        const range = selection.getRangeAt(0);
        range.deleteContents();
        const node = document.createTextNode(value);
        range.insertNode(node);
        range.setStartAfter(node);
        range.collapse(true);
        selection.removeAllRanges();
        selection.addRange(range);
        editorElement.dispatchEvent(new Event("input"));
    });

    /*
     * ------------------------------------------------
     * Finish editing when focus leaves the editor.
     * ------------------------------------------------
     */

    editorElement.addEventListener(
        "blur",
        (event) => {
            if (toolbar?.contains(event.relatedTarget as Node | null)) return;
            setTimeout(() => {
                if (toolbar?.contains(document.activeElement) || editorElement.contains(document.activeElement)) return;
                cleanup();
            }, 0);
        },
    );
    toolbar?.addEventListener("focusout", event => {
        if (toolbar.contains(event.relatedTarget as Node | null) ||
            editorElement.contains(event.relatedTarget as Node | null)) return;
        setTimeout(() => {
            if (toolbar.contains(document.activeElement) || editorElement.contains(document.activeElement)) return;
            cleanup();
        }, 0);
    });
}
