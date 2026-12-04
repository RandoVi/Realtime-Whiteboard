import { randomUUID } from "crypto";
import type { Arrow, BoardObject, CanvasText, Circle, Rectangle, Stroke, Triangle } from "@whiteboard/common";
import type { AiViewport } from "./AiBoardService";

export type LayoutBox = { x: number; y: number; width: number; height: number };
export type LayoutRequest = { x: number; y: number; width: number; height: number };

export function objectBox(object: BoardObject): LayoutBox | null {
    if (object.type === "circle") {
        return { x: object.x - object.radius, y: object.y - object.radius,
            width: object.radius * 2, height: object.radius * 2 };
    }
    if ("width" in object && "height" in object && "x" in object && "y" in object) {
        return { x: Math.min(object.x, object.x + object.width),
            y: Math.min(object.y, object.y + object.height),
            width: Math.abs(object.width), height: Math.abs(object.height) };
    }
    return null;
}

export function visualBox(object: BoardObject): LayoutBox | null {
    const box = objectBox(object);
    if (!box || !("rotation" in object) || object.type === "circle") return box;
    const cosine = Math.abs(Math.cos(object.rotation));
    const sine = Math.abs(Math.sin(object.rotation));
    const width = box.width * cosine + box.height * sine;
    const height = box.width * sine + box.height * cosine;
    return { x: box.x + (box.width - width) / 2,
        y: box.y + (box.height - height) / 2, width, height };
}

function overlaps(a: LayoutBox, b: LayoutBox, gap: number): boolean {
    return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x &&
        a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;
}

export function planLayout(viewport: AiViewport, blockers: LayoutBox[], requests: LayoutRequest[], hasConnectors: boolean): LayoutBox[] | null {
    if (requests.length === 0) return [];
    const margin = 24;
    const area = { x: viewport.x + margin, y: viewport.y + margin,
        width: viewport.width - margin * 2, height: viewport.height - margin * 2 };
    if (area.width < 120 || area.height < 80) return null;

    const desiredWidth = Math.max(...requests.map(item => Math.min(400, Math.max(80, item.width))));
    const desiredHeight = Math.max(...requests.map(item => Math.min(300, Math.max(60, item.height))));
    const spanX = Math.max(...requests.map(item => item.x)) - Math.min(...requests.map(item => item.x));
    const spanY = Math.max(...requests.map(item => item.y)) - Math.min(...requests.map(item => item.y));
    const preferredColumns = spanY > spanX * 1.4 && spanY > 40
        ? 1 : Math.min(requests.length, Math.ceil(Math.sqrt(requests.length * area.width / area.height)));

    let best: { score: number; slots: LayoutBox[] } | null = null;
    const limit = Math.min(10, requests.length + blockers.length + 2);
    for (const gap of hasConnectors ? [72, 48, 36] : [48, 36, 24]) {
      for (let columns = 1; columns <= limit; columns++) {
        for (let rows = 1; rows <= limit; rows++) {
            if (columns * rows < requests.length) continue;
            const cellWidth = (area.width - gap * (columns - 1)) / columns;
            const cellHeight = (area.height - gap * (rows - 1)) / rows;
            if (cellWidth < 120 || cellHeight < 80) continue;
            const slots: LayoutBox[] = [];
            for (let row = 0; row < rows; row++) {
                for (let column = 0; column < columns; column++) {
                    const visualColumn = hasConnectors && row % 2 === 1 ? columns - 1 - column : column;
                    const slot = { x: area.x + visualColumn * (cellWidth + gap),
                        y: area.y + row * (cellHeight + gap), width: cellWidth, height: cellHeight };
                    if (blockers.every(box => !overlaps(slot, box, 12))) slots.push(slot);
                }
            }
            if (slots.length < requests.length) continue;
            const scale = Math.min(1, cellWidth / desiredWidth, cellHeight / desiredHeight);
            if (scale < 0.6) continue;
            const score = scale * 1000 - (columns * rows - requests.length) * 12 -
                Math.abs(columns - preferredColumns) * 8 - (rows - 1) * 2 + gap;
            if (!best || score > best.score) best = { score, slots: slots.slice(0, requests.length) };
        }
      }
    }
    return best?.slots ?? null;
}

export function fitObjectToSlot(object: BoardObject, slot: LayoutBox): BoardObject {
    const box = objectBox(object);
    if (!box || !("x" in object) || !("y" in object)) return object;
    const rotated = visualBox(object) ?? box;
    const scale = Math.min(1, slot.width / Math.max(1, rotated.width), slot.height / Math.max(1, rotated.height));
    const width = box.width * scale;
    const height = box.height * scale;
    const left = slot.x + (slot.width - width) / 2;
    const top = slot.y + (slot.height - height) / 2;
    if (object.type === "circle") {
        const radius = Math.max(10, Math.min(slot.width, slot.height, object.radius * 2 * scale) / 2);
        return { ...object, x: left + width / 2, y: top + height / 2, radius };
    }
    if ("width" in object && "height" in object) {
        return { ...object, x: left, y: top,
            width: Math.max(20, width), height: Math.max(20, height) } as BoardObject;
    }
    return object;
}

export function fitIllustration(objects: BoardObject[], viewport: AiViewport,
    blockers: LayoutBox[]): BoardObject[] | null {
    const boxes = objects.map(visualBox).filter((box): box is LayoutBox => box !== null);
    if (boxes.length === 0) return objects;
    const left = Math.min(...boxes.map(box => box.x));
    const top = Math.min(...boxes.map(box => box.y));
    const right = Math.max(...boxes.map(box => box.x + box.width));
    const bottom = Math.max(...boxes.map(box => box.y + box.height));
    const source = { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
    const margin = 24;
    const area = { x: viewport.x + margin, y: viewport.y + margin,
        width: viewport.width - margin * 2, height: viewport.height - margin * 2 };
    if (area.width < 80 || area.height < 80) return null;
    const relevantBlockers = blockers.filter(box => overlaps(box, area, 0));
    const maximumScale = Math.min(1.5, area.width / source.width, area.height / source.height);
    if (!Number.isFinite(maximumScale) || maximumScale < 0.05) return null;

    let placement: { x: number; y: number; scale: number } | null = null;
    // Test the group as one rectangle. A single obstacle should not reserve an entire grid cell.
    for (const fraction of [1, 0.85, 0.7, 0.55, 0.4, 0.3, 0.2]) {
        const scale = maximumScale * fraction;
        if (scale < 0.05) break;
        const width = source.width * scale;
        const height = source.height * scale;
        const maxX = area.x + area.width - width;
        const maxY = area.y + area.height - height;
        const centerX = area.x + (area.width - width) / 2;
        const centerY = area.y + (area.height - height) / 2;
        const candidates: { x: number; y: number }[] = [{ x: centerX, y: centerY }];
        for (let row = 0; row <= 8; row++) {
            for (let column = 0; column <= 10; column++) {
                candidates.push({ x: area.x + (maxX - area.x) * column / 10,
                    y: area.y + (maxY - area.y) * row / 8 });
            }
        }
        for (const box of relevantBlockers) {
            candidates.push(
                { x: box.x + box.width + 12, y: box.y },
                { x: box.x - width - 12, y: box.y },
                { x: box.x, y: box.y + box.height + 12 },
                { x: box.x, y: box.y - height - 12 },
            );
        }
        const valid = candidates.filter(candidate => {
            if (candidate.x < area.x || candidate.y < area.y || candidate.x > maxX || candidate.y > maxY) return false;
            const group = { ...candidate, width, height };
            return relevantBlockers.every(box => !overlaps(group, box, 8));
        });
        if (valid.length > 0) {
            valid.sort((a, b) => Math.hypot(a.x - centerX, a.y - centerY) -
                Math.hypot(b.x - centerX, b.y - centerY));
            placement = { ...valid[0]!, scale };
            break;
        }
    }
    if (!placement) return null;
    const { scale } = placement;
    const offsetX = placement.x;
    const offsetY = placement.y;
    return objects.map(object => {
        if (!("x" in object) || !("y" in object)) return object;
        const base = { ...object,
            x: offsetX + (object.x - source.x) * scale,
            y: offsetY + (object.y - source.y) * scale };
        if (object.type === "circle") return { ...base, radius: object.radius * scale };
        if ("width" in object && "height" in object) {
            const sized = { ...base, width: object.width * scale, height: object.height * scale };
            if (object.type === "text" || object.type === "textbox") {
                return { ...sized, fontSize: Math.max(10, object.fontSize * scale),
                    ...(object.type === "text" && object.runs ? { runs: object.runs.map(run => ({
                        ...run, ...(run.fontSize ? { fontSize: Math.max(10, run.fontSize * scale) } : {}),
                    })) } : {}) };
            }
            return sized as BoardObject;
        }
        return base as BoardObject;
    });
}

function clampToViewport(box: LayoutBox, viewport: AiViewport): LayoutBox {
    const pad = 12;
    return {
        ...box,
        x: Math.max(viewport.x + pad, Math.min(box.x, viewport.x + viewport.width - box.width - pad)),
        y: Math.max(viewport.y + pad, Math.min(box.y, viewport.y + viewport.height - box.height - pad)),
    };
}

export function placeObject(object: BoardObject, occupied: LayoutBox[], viewport: AiViewport): BoardObject {
    const original = visualBox(object);
    if (!original || !("x" in object) || !("y" in object)) return object;
    const step = 36;
    const candidates: LayoutBox[] = [clampToViewport(original, viewport)];
    for (let ring = 1; ring <= 16; ring++) {
        for (let dx = -ring; dx <= ring; dx++) {
            for (let dy = -ring; dy <= ring; dy++) {
                if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
                candidates.push(clampToViewport({ ...original,
                    x: original.x + dx * step, y: original.y + dy * step }, viewport));
            }
        }
    }
    const chosen = candidates.find(box => occupied.every(other => !overlaps(box, other, 48))) ?? candidates[0]!;
    occupied.push(chosen);
    return { ...object, x: object.x + chosen.x - original.x,
        y: object.y + chosen.y - original.y } as BoardObject;
}

function readableTextColor(fill: string): string {
    const rgb = [1, 3, 5].map(index => parseInt(fill.slice(index, index + 2), 16) / 255);
    const luminance = rgb[0]! * 0.2126 + rgb[1]! * 0.7152 + rgb[2]! * 0.0722;
    return luminance < 0.48 ? "#FFFFFF" : "#1E3A5F";
}

export function makeShapeLabel(shape: Rectangle | Circle | Triangle, label: string, requestedFontSize?: number): CanvasText {
    const box = objectBox(shape)!;
    const paddingX = shape.type === "rectangle" ? 8 : Math.max(8, box.width * 0.18);
    const paddingY = shape.type === "rectangle" ? 8 : Math.max(8, box.height * 0.18);
    const width = Math.max(20, box.width - paddingX * 2);
    const height = Math.max(20, box.height - paddingY * 2);
    let fontSize = Math.max(12, Math.min(48, requestedFontSize ?? 20));
    while (fontSize > 12) {
        const charsPerLine = Math.max(1, Math.floor(width / (fontSize * 0.58)));
        const lineCount = label.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
        if (lineCount * fontSize * 1.35 + 28 <= height) break;
        fontSize -= 1;
    }
    return {
        id: randomUUID(), type: "text",
        x: box.x + paddingX, y: box.y + paddingY,
        width, height, rotation: shape.rotation,
        text: label, fontSize, fontFamily: "Arial", fontWeight: 600,
        fill: readableTextColor(shape.fill),
    };
}

export function makeConnectorLabel(arrow: Arrow, label: string, viewport: AiViewport,
    occupied: LayoutBox[]): CanvasText {
    const width = Math.max(100, Math.min(160, arrow.width));
    const charactersPerLine = Math.max(1, Math.floor((width - 24) / (14 * 0.68)));
    const lines = label.split("\n").reduce((total, part) =>
        total + Math.max(1, Math.ceil(part.length / charactersPerLine)), 0);
    const height = Math.max(48, 28 + lines * 20);
    const centerX = arrow.x + arrow.width / 2;
    const centerY = arrow.y + arrow.height / 2;
    const direction = arrow.rotation + Math.PI;
    const perpendicularX = -Math.sin(direction);
    const perpendicularY = Math.cos(direction);
    const candidates = [72, -72, 100, -100, 48, -48, 0].map(offset =>
        clampToViewport({ x: centerX + perpendicularX * offset - width / 2,
            y: centerY + perpendicularY * offset - height / 2, width, height }, viewport));
    const box = candidates.find(candidate => occupied.every(other => !overlaps(candidate, other, 4))) ?? candidates[0]!;
    occupied.push(box);
    return {
        id: randomUUID(), type: "text",
        x: box.x, y: box.y,
        width, height, rotation: 0,
        text: label, fontSize: 14, fontFamily: "Arial", fontWeight: 600,
        fill: "#1E3A5F",
    };
}

function edgeDistance(object: BoardObject, box: LayoutBox, ux: number, uy: number): number {
    if (object.type === "circle") return object.radius;
    const angle = "rotation" in object ? object.rotation : 0;
    const localX = ux * Math.cos(angle) + uy * Math.sin(angle);
    const localY = -ux * Math.sin(angle) + uy * Math.cos(angle);
    const horizontal = Math.abs(localX) < 0.0001 ? Infinity : box.width / 2 / Math.abs(localX);
    const vertical = Math.abs(localY) < 0.0001 ? Infinity : box.height / 2 / Math.abs(localY);
    return Math.min(horizontal, vertical);
}

export function connectObjects(from: BoardObject, to: BoardObject, fill: string, stroke: string): Arrow | null {
    const a = objectBox(from);
    const b = objectBox(to);
    if (!a || !b) return null;
    const ax = a.x + a.width / 2;
    const ay = a.y + a.height / 2;
    const bx = b.x + b.width / 2;
    const by = b.y + b.height / 2;
    const dx = bx - ax;
    const dy = by - ay;
    const distance = Math.hypot(dx, dy);
    if (distance < 1) return null;
    const ux = dx / distance;
    const uy = dy / distance;
    const start = edgeDistance(from, a, ux, uy) + 8;
    const end = edgeDistance(to, b, ux, uy) + 8;
    const length = distance - start - end;
    if (length < 20) return null;
    const midpointX = (ax + ux * start + bx - ux * end) / 2;
    const midpointY = (ay + uy * start + by - uy * end) / 2;
    const height = Math.max(20, Math.min(42, length * 0.18));
    return {
        id: randomUUID(), type: "arrow",
        x: midpointX - length / 2, y: midpointY - height / 2,
        width: length, height,
        // The board's arrow head is on its left at zero rotation.
        rotation: Math.atan2(dy, dx) - Math.PI,
        fill, stroke, strokeWidth: 2,
    };
}

export function makeSketchConnector(guide: Arrow): Stroke {
    const direction = guide.rotation + Math.PI;
    const ux = Math.cos(direction);
    const uy = Math.sin(direction);
    const centerX = guide.x + guide.width / 2;
    const centerY = guide.y + guide.height / 2;
    const length = Math.min(105, guide.width);
    const half = length / 2;
    const headLength = Math.min(13, length * 0.35);
    const end = { x: centerX + ux * half, y: centerY + uy * half };
    const headBase = { x: end.x - ux * headLength, y: end.y - uy * headLength };
    const sideX = -uy * headLength * 0.55;
    const sideY = ux * headLength * 0.55;
    return {
        id: randomUUID(), type: "stroke", stroke: guide.fill, strokeWidth: 3,
        points: [
            { x: centerX - ux * half, y: centerY - uy * half }, end,
            { x: headBase.x + sideX, y: headBase.y + sideY }, end,
            { x: headBase.x - sideX, y: headBase.y - sideY }, end,
        ],
        breaks: [2, 4],
    };
}
