import type { CanvasText } from "@common/shapes/CanvasText";
import type { Camera } from "../../camera/Camera";
import { TEXT_LINE_HEIGHT } from "./textConstants";
import { wrapText } from "./wrapText";
import { getYoutubeVideo } from "../textbox/youtubeVideo";
import { renderYoutubeCard } from "../textbox/renderYoutubeCard";
import { contrastOutline } from "../../rendering/contrastOutline";

type Segment = { text: string; width: number; fontSize: number; fontFamily: string;
    fontWeight: number; fontStyle: "normal" | "italic";
    textDecoration: "none" | "underline"; fill: string };

function drawUnderline(context: CanvasRenderingContext2D, x: number, centerY: number,
    width: number, fontSize: number, fill: string): void {
    const y = centerY + fontSize * 0.43;
    const thickness = Math.max(1, fontSize * 0.06);
    const edge = Math.max(1, Math.min(2, fontSize * 0.08));
    context.fillStyle = contrastOutline(fill);
    context.fillRect(x - edge, y - edge, width + edge * 2, thickness + edge * 2);
    context.fillStyle = fill;
    context.fillRect(x, y, width, thickness);
}

function drawText(context: CanvasRenderingContext2D, value: string, x: number, y: number,
    fill: string, fontSize: number) {
    context.strokeStyle = contrastOutline(fill);
    context.lineWidth = Math.max(2, Math.min(4, fontSize * 0.16));
    context.lineJoin = "round";
    context.strokeText(value, x, y);
    context.fillStyle = fill;
    context.fillText(value, x, y);
}

function renderStyledText(context: CanvasRenderingContext2D, text: CanvasText,
    width: number, scale: number) {
    const runs = text.runs ?? [];
    const lines: { segments: Segment[]; width: number; height: number }[] = [];
    let segments: Segment[] = [];
    let lineWidth = 0;
    let lineHeight = text.fontSize * scale * TEXT_LINE_HEIGHT;
    const available = Math.max(1, width - 24 * scale);
    const finishLine = () => {
        lines.push({ segments, width: lineWidth, height: lineHeight });
        segments = [];
        lineWidth = 0;
        lineHeight = text.fontSize * scale * TEXT_LINE_HEIGHT;
    };
    let offset = 0;
    for (const character of text.text) {
        if (character === "\n") {
            finishLine();
            offset += character.length;
            continue;
        }
        const run = runs.find(item => item.start <= offset && offset < item.end);
        const fontSize = (run?.fontSize ?? text.fontSize) * scale;
        const fontFamily = run?.fontFamily ?? text.fontFamily;
        const fontWeight = run?.fontWeight ?? text.fontWeight;
        const fontStyle = run?.fontStyle ?? text.fontStyle ?? "normal";
        const textDecoration = run?.textDecoration ?? text.textDecoration ?? "none";
        const fill = run?.fill ?? text.fill;
        context.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
        const characterWidth = context.measureText(character).width;
        if (lineWidth > 0 && lineWidth + characterWidth > available) finishLine();
        const last = segments.at(-1);
        if (last && last.fontSize === fontSize && last.fontFamily === fontFamily &&
            last.fontWeight === fontWeight && last.fontStyle === fontStyle &&
            last.textDecoration === textDecoration && last.fill === fill) {
            last.text += character;
            last.width += characterWidth;
        } else segments.push({ text: character, width: characterWidth,
            fontSize, fontFamily, fontWeight, fontStyle, textDecoration, fill });
        lineWidth += characterWidth;
        lineHeight = Math.max(lineHeight, fontSize * TEXT_LINE_HEIGHT);
        offset += character.length;
    }
    finishLine();
    let y = -lines.reduce((sum, line) => sum + line.height, 0) / 2;
    context.textAlign = "left";
    context.textBaseline = "middle";
    for (const line of lines) {
        let x = text.textAlign === "left" ? -width / 2 + 12 * scale : -line.width / 2;
        for (const segment of line.segments) {
            context.font = `${segment.fontStyle} ${segment.fontWeight} ${segment.fontSize}px ${segment.fontFamily}`;
            drawText(context, segment.text, x, y + line.height / 2, segment.fill, segment.fontSize);
            if (segment.textDecoration === "underline") {
                drawUnderline(context, x, y + line.height / 2, segment.width, segment.fontSize, segment.fill);
            }
            x += segment.width;
        }
        y += line.height;
    }
}

export function renderText(
    context: CanvasRenderingContext2D,
    text: CanvasText,
    camera: Camera,
) {
    const video = getYoutubeVideo(text.text);
    if (video) {
        renderYoutubeCard(context, text, camera, video);
        return;
    }

    const width = text.width * camera.scale;
    const height = text.height * camera.scale;
    const centerX =
        (text.x + text.width / 2) * camera.scale + camera.offsetX;
    const centerY =
        (text.y + text.height / 2) * camera.scale + camera.offsetY;

    const fontSize = text.fontSize * camera.scale;
    const padding = 12 * camera.scale;
    const lineHeight = fontSize * TEXT_LINE_HEIGHT;

    context.save();
    context.translate(centerX, centerY);
    context.rotate(text.rotation);

    if (text.background) {
        context.fillStyle = text.background;
        context.fillRect(-width / 2, -height / 2, width, height);
    }

    if (text.stroke && text.strokeWidth && text.strokeWidth > 0) {
        const lineWidth = Math.min(text.strokeWidth * camera.scale, width, height);
        const inset = lineWidth / 2;
        context.strokeStyle = text.stroke;
        context.lineWidth = lineWidth;
        context.strokeRect(-width / 2 + inset, -height / 2 + inset,
            width - lineWidth, height - lineWidth);
    }

    context.beginPath();
    context.rect(-width / 2, -height / 2, width, height);
    context.clip();

    if (text.runs?.length) {
        renderStyledText(context, text, width, camera.scale);
        context.restore();
        return;
    }

    context.font =
        `${text.fontStyle ?? "normal"} ${text.fontWeight} ${fontSize}px ${text.fontFamily}`;
    context.fillStyle = text.fill;
    context.textAlign = text.textAlign === "left" ? "left" : "center";
    context.textBaseline = "middle";

    const lines = wrapText(
        context,
        text.text,
        Math.max(1, width - padding * 2),
    );

    const firstLineY =
        -(lines.length * lineHeight) / 2 + lineHeight / 2;

    lines.forEach((line, index) => {
        const x = text.textAlign === "left" ? -width / 2 + padding : 0;
        const y = firstLineY + index * lineHeight;
        drawText(context, line, x, y, text.fill, fontSize);
        if (text.textDecoration === "underline" && line) {
            const lineWidth = context.measureText(line).width;
            drawUnderline(context, text.textAlign === "left" ? x : x - lineWidth / 2,
                y, lineWidth, fontSize, text.fill);
        }
    });

    context.restore();
}
