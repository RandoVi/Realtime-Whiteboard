import type { CanvasText, Textbox } from "@common/shapes";
import { TEXT_LINE_HEIGHT } from "./text/textConstants";
import { wrapText } from "./text/wrapText";

type TextObject = CanvasText | Textbox;

export function getMinimumTextSize(
    object: TextObject,
    width: number,
): { width: number; height: number } {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    if (!context) {
        throw new Error("Canvas text measurement is unavailable");
    }

    context.font =
        `${object.type === "text" ? object.fontStyle ?? "normal" : "normal"} ${object.fontWeight} ${object.fontSize}px ${object.fontFamily}`;

    const padding = object.type === "textbox" ? 14 : 12;
    const topStrip = object.type === "textbox" ? 36 : 0;

    if (object.type === "text" && object.runs?.length) {
        const glyphs: { character: string; width: number; height: number }[] = [];
        let offset = 0;
        let wordWidth = 0;
        let longestWord = 0;
        for (const character of object.text) {
            const run = object.runs.find(item => item.start <= offset && offset < item.end);
            const fontSize = run?.fontSize ?? object.fontSize;
            context.font = `${run?.fontStyle ?? object.fontStyle ?? "normal"} ${run?.fontWeight ?? object.fontWeight} ${fontSize}px ${run?.fontFamily ?? object.fontFamily}`;
            const glyphWidth = context.measureText(character).width;
            glyphs.push({ character, width: glyphWidth, height: fontSize * TEXT_LINE_HEIGHT });
            if (/\s/.test(character)) {
                longestWord = Math.max(longestWord, wordWidth);
                wordWidth = 0;
            } else wordWidth += glyphWidth;
            offset += character.length;
        }
        longestWord = Math.max(longestWord, wordWidth);
        const minimumWidth = Math.ceil(Math.max(40, longestWord + padding * 2 + 2));
        const usableWidth = Math.max(1, Math.max(width, minimumWidth) - padding * 2);
        let lineWidth = 0;
        let lineHeight = object.fontSize * TEXT_LINE_HEIGHT;
        let totalHeight = 0;
        for (const glyph of glyphs) {
            if (glyph.character === "\n") {
                totalHeight += lineHeight;
                lineWidth = 0;
                lineHeight = object.fontSize * TEXT_LINE_HEIGHT;
                continue;
            }
            if (lineWidth > 0 && lineWidth + glyph.width > usableWidth) {
                totalHeight += lineHeight;
                lineWidth = 0;
                lineHeight = object.fontSize * TEXT_LINE_HEIGHT;
            }
            lineWidth += glyph.width;
            lineHeight = Math.max(lineHeight, glyph.height);
        }
        return { width: minimumWidth,
            height: Math.ceil(padding * 2 + totalHeight + lineHeight + 4) };
    }

    const words = object.text.match(/\S+/g) ?? [];
    const longestWord = Math.max(
        0,
        ...words.map(word => context.measureText(word).width),
    );

    const minimumWidth = Math.ceil(
        Math.max(40, longestWord + padding * 2 + 2),
    );

    const usableWidth = Math.max(
        1,
        Math.max(width, minimumWidth) - padding * 2,
    );

    const lines = wrapText(
        context,
        object.text,
        usableWidth,
    );

    const lineHeight = object.fontSize * TEXT_LINE_HEIGHT;

    return {
        width: minimumWidth,
        height: Math.ceil(
            topStrip +
            padding * 2 +
            Math.max(1, lines.length) * lineHeight +
            4,
        ),
    };
}
