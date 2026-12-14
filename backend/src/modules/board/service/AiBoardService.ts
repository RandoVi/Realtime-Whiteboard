import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import { getYoutubeVideo, type BoardObject, type EditorCommand } from "@whiteboard/common";
import { appError, AppErrorCode, AppException } from "../../../lib/errors/app.exception";
import { connectObjects, fitIllustration, fitObjectToSlot, makeConnectorLabel, makeShapeLabel, makeSketchConnector, placeObject, planLayout, visualBox,
    type LayoutBox, type LayoutRequest } from "./AiLayout";
import { buildPreset, type PresetType } from "./AiPresets";
import { exampleThreeGenerationFamily } from "./AiStructuredPresets";
import { exampleExtensiveFamily, singleChildFamily } from "./AiExtendedFamilyExample";
import { AI_MODEL_TIMEOUT_MS, requestAiModel } from "./AiModelProvider";

export type AiViewport = { x: number; y: number; width: number; height: number };

type ShapeType = "text" | "textbox" | "rectangle" | "circle" | "triangle" | "arrow";
type ModelOperation = {
    action: "create" | "update" | "connect";
    objectType: ShapeType | "card" | "connector" | PresetType;
    targetId?: string;
    anchorId?: string;
    placement?: "behind";
    ref?: string;
    fromRef?: string;
    toRef?: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    radius?: number;
    rotation?: number;
    text?: string;
    fill?: string;
    background?: string;
    stroke?: string;
    strokeWidth?: number;
    fontSize?: number;
    title?: unknown;
    columns?: unknown;
    rows?: unknown;
    footer?: unknown;
    items?: unknown;
    stops?: unknown;
    legs?: unknown;
    root?: unknown;
    center?: unknown;
    branches?: unknown;
    start?: unknown;
    end?: unknown;
    nodes?: unknown;
    edges?: unknown;
    direction?: unknown;
    people?: unknown;
    families?: unknown;
    unions?: unknown;
    parentChild?: unknown;
};

export type AiProposal = {
    summary: string;
    commands: EditorCommand[];
    sourceObjects: BoardObject[];
};

const SHAPE_TYPES: ShapeType[] = ["text", "textbox", "rectangle", "circle", "triangle", "arrow"];
const PRESET_TYPES: PresetType[] = ["table", "timeline", "route", "tree", "hierarchy",
    "binaryTree", "graph", "familyTree", "mindmap"];
const NUMBER_FIELDS = ["x", "y", "width", "height", "radius", "rotation", "strokeWidth", "fontSize"] as const;
const COLOR_FIELDS = ["fill", "background", "stroke"] as const;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const MAX_AI_COMMANDS = 300;

function selectedContextObject(object: BoardObject): object {
    if (object.type === "stroke") {
        const bounds = object.points.reduce((box, point) => ({
            minX: Math.min(box.minX, point.x), minY: Math.min(box.minY, point.y),
            maxX: Math.max(box.maxX, point.x), maxY: Math.max(box.maxY, point.y),
        }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
        return { id: object.id, type: object.type, stroke: object.stroke,
            bounds: object.points.length ? { x: bounds.minX, y: bounds.minY,
                width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY }
                : null };
    }
    if (object.type === "text") return {
        id: object.id, type: object.type, x: object.x, y: object.y,
        width: object.width, height: object.height, rotation: object.rotation,
        text: object.text, fontSize: object.fontSize, fill: object.fill,
        background: object.background, stroke: object.stroke,
    };
    return object;
}

function wantsEmptyVerticalBranches(instruction: string): boolean {
    return /\b(add|create)\b/i.test(instruction) && /\b(2|two)\b/i.test(instruction) &&
        /\bbranches?\b/i.test(instruction) && /\b(empty|blank)\b/i.test(instruction) &&
        /\b(up|above|top)\b/i.test(instruction) && /\b(down|below|bottom)\b/i.test(instruction);
}

function requestedBinaryRange(instruction: string): { start: number; end: number } | null {
    if (!/\bbinary\b.*\btree\b/i.test(instruction)) return null;
    const match = instruction.match(/\bbetween\s+(-?\d+)\s+and\s+(-?\d+)\b/i)
        ?? instruction.match(/\bfrom\s+(-?\d+)\s+to\s+(-?\d+)\b/i);
    if (!match) return null;
    const start = Number(match[1]);
    const end = Number(match[2]);
    return Number.isSafeInteger(start) && Number.isSafeInteger(end) ? { start, end } : null;
}

function wantsExampleFamilyTree(instruction: string): boolean {
    const normalized = instruction.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return /^create a family tree with (?:three|3) generations showing parents children and relationships$/.test(normalized);
}

function wantsExtensiveFictionalFamily(instruction: string): boolean {
    return /\bfamily\s+tree\b/i.test(instruction) && /\bfictional\b/i.test(instruction) &&
        /\b(?:extensive|multi[ -]?generational|fully expand)\b/i.test(instruction) &&
        !/\b\d+\s+(?:people|persons|individuals|generations)\b/i.test(instruction) &&
        !/\b(?:named|called)\s+[A-Z][a-z]+/i.test(instruction);
}

function requestedSingleChildFamily(instruction: string): {
    generations: number; foundingName: string; birthYear: number } | null {
    if (!/\bfamily\s+tree\b/i.test(instruction) ||
        !/\b(?:each|every)\s+(?:time\s+)?(?:pair|couple)\s+has\s+(?:1|one)\s+child\b/i.test(instruction)) return null;
    const count = instruction.match(/\b([3-8])\s+generations?\b/i);
    const founder = instruction.match(/\bstart\s+with\s+([A-Z][a-z]+\s+[A-Z][a-z]+)\s+born\s+in\s+(\d{4})\b/i);
    if (!count || !founder) return null;
    const generations = Number(count[1]);
    const birthYear = Number(founder[2]);
    if (birthYear < 1700 || birthYear + (generations - 1) * 28 + 1 > new Date().getFullYear()) return null;
    return { generations, foundingName: founder[1]!, birthYear };
}

function requestedTripDays(instruction: string): number | null {
    const match = instruction.match(/\b(\d{1,2})\s*[- ]?\s*days?\b/i);
    const days = match ? Number(match[1]) : 0;
    return days > 0 && days <= 30 ? days : null;
}

function validateTripLength(instruction: string, type: PresetType, operation: ModelOperation): void {
    const days = requestedTripDays(instruction);
    if (!days || !/\b(?:travel|trip|itinerary|journey|tour)\b/i.test(instruction)) return;
    const onePlaceEachDay = /\b(?:every|each)\s+day\b.*\b(?:new|different)\s+(?:place|location|city|town)\b/i.test(instruction);
    const entries = type === "table" ? operation.rows : type === "timeline" ? operation.items
        : type === "route" && onePlaceEachDay ? operation.stops : null;
    if (!Array.isArray(entries)) return;
    if (entries.length !== days) throw appError(AppErrorCode.INVALID_INPUT, {
        details: `AI returned ${entries.length} ${type === "route" ? "places" : "days"} for a ${days}-day trip. Try again with one entry per day.`,
    });
    if (type === "route" && onePlaceEachDay) {
        const places = entries.map((entry: unknown) => {
            const text = entry && typeof entry === "object" && !Array.isArray(entry)
                ? (entry as { label?: unknown }).label : undefined;
            return typeof text === "string" ? text.trim().replace(/^day\s*\d+\s*[-:–—]\s*/i, "").toLowerCase()
                : "";
        });
        if (places.some(place => !place) || new Set(places).size !== places.length) {
            throw appError(AppErrorCode.INVALID_INPUT, {
                details: "AI repeated a place in a trip that requests a new place every day. Try again.",
            });
        }
    }
}

function addEmptyVerticalBranches(selected: BoardObject[], viewport: AiViewport,
    existingObjects: BoardObject[]): AiProposal {
    const textNodes = selected.filter((object): object is Extract<BoardObject, { type: "text" }> =>
        object.type === "text" && !!object.background && !!object.stroke);
    const largestSize = Math.max(0, ...textNodes.map(node => node.fontSize));
    const roots = textNodes.filter(node => node.fontSize === largestSize);
    if (roots.length !== 1 || selected.filter(object => object.type === "stroke").length < 2) {
        throw appError(AppErrorCode.INVALID_INPUT, {
            details: "Select the entire mind map, including its center and connectors, to add branches.",
        });
    }
    const root = roots[0]!;
    const centerX = root.x + root.width / 2;
    const width = Math.min(300, Math.max(220, root.width * 0.85));
    const height = 86;
    const blockers = existingObjects.filter(object => object.type !== "stroke")
        .map(visualBox).filter((box): box is LayoutBox => box !== null);
    const fits = (box: LayoutBox) => box.x >= viewport.x + 24 &&
        box.x + box.width <= viewport.x + viewport.width - 24 &&
        box.y >= viewport.y + 24 &&
        box.y + box.height <= viewport.y + viewport.height - 24 &&
        blockers.every(other => box.x + box.width + 16 <= other.x ||
            box.x >= other.x + other.width + 16 || box.y + box.height + 16 <= other.y ||
            box.y >= other.y + other.height + 16);
    const makeBranch = (side: "above" | "below", stroke: string, background: string) => {
        const x = centerX - width / 2;
        const candidate = [150, 210, 270, 330, 390, 450, 510, 570, 630]
            .map(gap => ({ x, y: side === "above" ? root.y - gap - height
                : root.y + root.height + gap, width, height })).find(fits);
        if (!candidate) throw appError(AppErrorCode.INVALID_INPUT, {
            details: `No clear space ${side} the mind map center for an empty branch. Move the map or clear space and try again.`,
        });
        const node: BoardObject = { id: randomUUID(), type: "text", ...candidate,
            rotation: 0, text: "", fontSize: 21, fontFamily: root.fontFamily,
            fontWeight: root.fontWeight, fill: root.fill, background, stroke, strokeWidth: 2.5 };
        const startY = side === "above" ? root.y : root.y + root.height;
        const endY = side === "above" ? candidate.y + height : candidate.y;
        const line: BoardObject = { id: randomUUID(), type: "stroke", stroke, strokeWidth: 3,
            points: [{ x: centerX, y: startY }, { x: centerX, y: (startY + endY) / 2 },
                { x: centerX, y: endY }] };
        return { node, line };
    };
    const above = makeBranch("above", "#F97316", "#FFF4E8");
    const below = makeBranch("below", "#1E3A5F", "#EFF4FA");
    return {
        summary: "Added two empty main branches above and below the mind map center.",
        commands: [above.line, above.node, below.line, below.node].map(boardObject =>
            ({ type: "createBoardObject" as const, boardObject })),
        sourceObjects: structuredClone(selected),
    };
}

function finiteNumber(value: unknown, fallback: number, min: number, max: number, field = "geometry"): number {
    if (value === undefined) return fallback;
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: `AI proposed invalid ${field}` });
    }
    return value;
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number, field: string): number {
    if (value === undefined) return fallback;
    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: `AI proposed invalid ${field}` });
    }
    return Math.max(min, Math.min(max, value));
}

function rotation(value: unknown): number {
    if (value === undefined) return 0;
    if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 360) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "AI proposed invalid rotation" });
    }
    // Board objects store radians; models sometimes return an angle in degrees.
    return Math.abs(value) > Math.PI * 2 ? value * Math.PI / 180 : value;
}

function color(value: unknown, fallback: string): string {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !COLOR_PATTERN.test(value)) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "AI proposed an invalid color" });
    }
    return value;
}

function text(value: unknown, fallback = ""): string {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || value.length > 1000) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "AI proposed invalid text" });
    }
    return value;
}

function createObject(operation: ModelOperation & { objectType: ShapeType }, viewport: AiViewport): BoardObject {
    const x = finiteNumber(operation.x, viewport.x + viewport.width / 2, -1_000_000, 1_000_000);
    const y = finiteNumber(operation.y, viewport.y + viewport.height / 2, -1_000_000, 1_000_000);
    const objectRotation = rotation(operation.rotation);
    const id = randomUUID();
    const video = (operation.objectType === "text" || operation.objectType === "textbox") &&
        typeof operation.text === "string" ? getYoutubeVideo(operation.text) : null;
    const width = boundedNumber(operation.width, video ? 320 : 220, 20, 2000, "width");
    const height = boundedNumber(operation.height, video ? 180 : 100, 20, 2000, "height");

    if (operation.objectType === "text" || operation.objectType === "textbox") {
        const base = {
            id, type: operation.objectType, x, y, width, height, rotation: objectRotation,
            text: text(operation.text),
            fontSize: boundedNumber(operation.fontSize, 20, 10, 256, "font size"),
            fontFamily: "Arial", fontWeight: 400,
            fill: color(operation.fill, "#1E3A5F"),
        };
        return operation.objectType === "textbox"
            ? { ...base, type: "textbox", background: color(operation.background, "#FFF4E8") }
            : { ...base, type: "text" };
    }

    const shape = {
        id, x, y, rotation: objectRotation,
        fill: color(operation.fill, "#FFF4E8"),
        stroke: color(operation.stroke, "#1E3A5F"),
        strokeWidth: boundedNumber(operation.strokeWidth, 3, 0, 30, "stroke width"),
    };
    if (operation.objectType === "circle") {
        return { ...shape, type: "circle", radius: boundedNumber(operation.radius, 60, 10, 1000, "radius") };
    }
    return { ...shape, type: operation.objectType, width, height };
}

function orientStandaloneArrow(object: BoardObject): BoardObject {
    if (object.type !== "arrow") return object;
    const width = Math.max(40, object.width);
    const height = Math.max(20, Math.min(42, width * 0.18));
    return {
        ...object,
        x: object.x + (object.width - width) / 2,
        y: object.y + (object.height - height) / 2,
        width, height,
        // Gemini describes zero rotation as pointing right; the renderer points left.
        rotation: object.rotation - Math.PI,
    };
}

function referencesExistingObjects(instruction: string): boolean {
    return /\b(add|put|place|move|edit|change|resize|rotate|remove|delete|translate|rewrite|rephrase)\b/i.test(instruction) &&
        /\b(behind|around|next to|above|below|on top of|existing|selected|current|this|those|these|them|it)\b/i.test(instruction);
}

function wantsInPlaceTextEdit(instruction: string): boolean {
    return /\b(translate|rewrite|rephrase|paraphrase)\b/i.test(instruction) &&
        !/\b(create|add|new|copy|duplicate)\b/i.test(instruction);
}

function wantsVideoInsideSelectedBox(instruction: string): boolean {
    return /\b(?:youtube|video)\b/i.test(instruction) &&
        /\b(?:in|inside|into)\s+(?:(?:this|the|selected|current|my)\s+)?(?:text\s*)?(?:box|textbox|sticky\s*note|note)\b/i.test(instruction);
}

async function proposeVideoInsideSelectedBox(instruction: string, selected: BoardObject[]): Promise<AiProposal> {
    const target = selected[0];
    if (selected.length !== 1 || (target?.type !== "text" && target?.type !== "textbox")) {
        throw appError(AppErrorCode.INVALID_INPUT, {
            details: "Select one text box or sticky note to put the video inside.",
        });
    }
    const prompt = [
        "Put a YouTube video in the selected whiteboard text box by updating its text to one YouTube video URL.",
        "The existing box renders a link-only URL as a clickable video thumbnail. Do not create another object.",
        'Return only JSON: {"operations":[{"action":"update","objectType":"text","targetId":"exact selected ID","text":"https://www.youtube.com/watch?v=VIDEO_ID"}]}.',
        `Selected object: ${JSON.stringify(selectedContextObject(target))}`,
        `User instruction: ${instruction}`,
    ].join("\n");
    const { raw } = await requestAiModel(prompt);
    let parsed: unknown;
    try { parsed = JSON.parse(raw); }
    catch { throw appError(AppErrorCode.INVALID_INPUT, { details: "AI returned an invalid video link" }); }
    const operations = parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as { operations?: unknown }).operations : parsed;
    if (!Array.isArray(operations) || operations.length !== 1) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "AI did not return one video for the selected box" });
    }
    const operation = operations[0] as ModelOperation;
    if (!operation || (operation.action !== "update" && operation.action !== "create") ||
        (operation.targetId !== undefined && operation.targetId !== target.id) ||
        typeof operation.text !== "string") {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "AI returned a video outside the selected box" });
    }
    const videos = [...new Map([...operation.text.matchAll(/https?:\/\/[^\s<>"'()[\]]+/g)]
        .map(match => getYoutubeVideo(match[0].replace(/[.,;:!?)}\]]+$/, "")))
        .filter((video): video is NonNullable<typeof video> => video !== null)
        .map(video => [video.id, video])).values()];
    if (videos.length !== 1) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "AI did not return one valid YouTube video" });
    }
    return {
        summary: "Added a YouTube video inside the selected box.",
        commands: [updateObject({ action: "update", objectType: target.type,
            targetId: target.id, text: videos[0]!.url }, target)],
        sourceObjects: structuredClone(selected),
    };
}

function wantsInPlaceObjectEdit(instruction: string): boolean {
    return /^\s*(?:please\s+)?(?:edit|change|modify|move|resize|rotate|recolor|restyle)\b/i.test(instruction);
}

async function proposeInPlaceTextEdit(instruction: string, selected: BoardObject[]): Promise<AiProposal> {
    const targets = selected.filter((object): object is Extract<BoardObject, { type: "text" | "textbox" }> =>
        object.type === "text" || object.type === "textbox");
    if (targets.length === 0) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "Select a text or sticky note object to edit." });
    }
    const context = JSON.stringify(targets.map(object => ({ id: object.id, type: object.type, text: object.text })));
    if (context.length > 100_000) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "Selection is too large for one AI request" });
    }
    const prompt = [
        "Edit the existing selected whiteboard text objects in place. Do not create any board objects.",
        'Return only JSON: {"operations":[{"action":"update","objectType":"text","targetId":"exact selected ID","text":"edited text"}]}.',
        "Return exactly one update operation for each selected text object. Keep each object's ID and type unchanged. Include only action, objectType, targetId and text. Do not translate or rewrite URLs.",
        `Selected text objects: ${context}`,
        `User instruction: ${instruction}`,
    ].join("\n");
    const { raw } = await requestAiModel(prompt);
    let parsed: unknown;
    try { parsed = JSON.parse(raw); }
    catch { throw appError(AppErrorCode.INVALID_INPUT, { details: "AI returned invalid text edits" }); }
    const operations = parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as { operations?: unknown }).operations : parsed;
    if (!Array.isArray(operations) || operations.length !== targets.length) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "AI did not return an edit for every selected text object" });
    }
    const byId = new Map(targets.map(target => [target.id, target]));
    const edited = new Set<string>();
    const commands: EditorCommand[] = operations.map(rawOperation => {
        const operation = rawOperation as ModelOperation;
        // A single create-style text response can still be applied safely to the
        // one selected object; never let it turn into a separate board object.
        const singleCreate = targets.length === 1 && operation?.action === "create";
        const target = singleCreate ? targets[0] : byId.get(operation?.targetId ?? "");
        if (!target || edited.has(target.id) || (!singleCreate &&
            (operation.action !== "update" || operation.objectType !== target.type)) ||
            typeof operation.text !== "string") {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "AI returned an edit outside the selected text" });
        }
        edited.add(target.id);
        return updateObject({ action: "update", objectType: target.type, targetId: target.id,
            text: operation.text }, target);
    });
    return {
        summary: `Edited ${commands.length} selected text object${commands.length === 1 ? "" : "s"} in place.`,
        commands,
        sourceObjects: structuredClone(selected),
    };
}

function wantsCirclesBehind(instruction: string): boolean {
    return /\bcircles?\b.*\bbehind\b|\bbehind\b.*\bcircles?\b/i.test(instruction);
}

function anchoredShape(object: BoardObject, target: BoardObject): BoardObject {
    const box = visualBox(target);
    if (!box) throw appError(AppErrorCode.INVALID_INPUT, { details: "Selected object cannot anchor a shape" });
    if (object.type === "circle") {
        return { ...object, x: box.x + box.width / 2, y: box.y + box.height / 2,
            radius: Math.min(1000, Math.max(object.radius, Math.max(box.width, box.height) / 2 + 12)) };
    }
    if (object.type === "rectangle" || object.type === "triangle") {
        return { ...object, x: box.x - 12, y: box.y - 12,
            width: box.width + 24, height: box.height + 24 };
    }
    throw appError(AppErrorCode.INVALID_INPUT, { details: "Only shapes can be placed behind selected objects" });
}

function placeHeading(object: BoardObject, viewport: AiViewport, index: number, count: number, headerHeight: number): BoardObject {
    if (object.type !== "text") return object;
    const rowHeight = headerHeight / count;
    const width = Math.min(viewport.width - 48, Math.max(object.width, viewport.width * 0.65));
    const height = Math.max(40, rowHeight - 8);
    return {
        ...object,
        x: viewport.x + (viewport.width - width) / 2,
        y: viewport.y + index * rowHeight + 4,
        width, height,
        fontSize: Math.min(object.fontSize, Math.max(12, (height - 28) / 1.35)),
    };
}

function updateObject(operation: ModelOperation, target: BoardObject): EditorCommand {
    if (target.type !== operation.objectType) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "AI tried to change an object's type" });
    }
    const updates: Record<string, string | number> = {};
    for (const field of NUMBER_FIELDS) {
        const value = operation[field];
        if (value === undefined) continue;
        const allowed = field === "radius" ? target.type === "circle"
            : field === "fontSize" ? target.type === "text" || target.type === "textbox"
            : field === "strokeWidth" ? target.type !== "text" && target.type !== "textbox"
            : field === "width" || field === "height" ? target.type !== "circle"
            : true;
        if (!allowed) throw appError(AppErrorCode.INVALID_INPUT, { details: "AI proposed an invalid field" });
        if (field === "rotation") updates[field] = rotation(value);
        else if (field === "x" || field === "y") updates[field] = finiteNumber(value, 0, -1_000_000, 1_000_000, field);
        else {
            const limits = field === "strokeWidth" ? [0, 30]
                : field === "fontSize" ? [10, 256]
                : field === "radius" ? [10, 1000]
                : [20, 2000];
            updates[field] = boundedNumber(value, 0, limits[0]!, limits[1]!, field);
        }
    }
    for (const field of COLOR_FIELDS) {
        const value = operation[field];
        if (value === undefined) continue;
        const allowed = field === "background" ? target.type === "textbox"
            : field === "stroke" ? target.type !== "text" && target.type !== "textbox" : true;
        if (!allowed) throw appError(AppErrorCode.INVALID_INPUT, { details: "AI proposed an invalid field" });
        updates[field] = color(value, "#1E3A5F");
    }
    if (operation.text !== undefined) {
        if (target.type !== "text" && target.type !== "textbox") {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "AI tried to put text on a shape" });
        }
        updates.text = text(operation.text);
        if (target.type === "text" && target.runs?.length) {
            (updates as Record<string, unknown>).runs = [];
        }
    }
    if (Object.keys(updates).length === 0) {
        throw appError(AppErrorCode.INVALID_INPUT, { details: "AI proposed an empty edit" });
    }
    return { type: "updateBoardObject", boardObjectId: target.id, updates: updates as Partial<BoardObject> };
}

@Injectable()
export class AiBoardService {
    async propose(instruction: string, selected: BoardObject[], viewport: AiViewport,
        existingObjects: BoardObject[] = []): Promise<AiProposal> {
        if (selected.length === 0 && referencesExistingObjects(instruction)) {
            throw appError(AppErrorCode.INVALID_INPUT, {
                details: "Select the objects you want AI to place shapes behind or change, then try again.",
            });
        }
        if (selected.length > 0 && wantsInPlaceTextEdit(instruction)) {
            return proposeInPlaceTextEdit(instruction, selected);
        }
        if (selected.length > 0 && wantsVideoInsideSelectedBox(instruction)) {
            return proposeVideoInsideSelectedBox(instruction, selected);
        }
        const binaryRange = selected.length === 0 ? requestedBinaryRange(instruction) : null;
        if (binaryRange) {
            const occupied = existingObjects.map(visualBox).filter((box): box is LayoutBox =>
                box !== null && box.x < viewport.x + viewport.width &&
                box.x + box.width > viewport.x && box.y < viewport.y + viewport.height &&
                box.y + box.height > viewport.y);
            const preset = buildPreset("binaryTree", { action: "create", objectType: "binaryTree",
                ...binaryRange }, viewport, occupied);
            return { summary: `Complete binary decision tree for ${binaryRange.start}–${binaryRange.end}.`,
                commands: preset.commands, sourceObjects: [] };
        }
        const singleChild = selected.length === 0 ? requestedSingleChildFamily(instruction) : null;
        if (singleChild) {
            const occupied = existingObjects.map(visualBox).filter((box): box is LayoutBox =>
                box !== null && box.x < viewport.x + viewport.width &&
                box.x + box.width > viewport.x && box.y < viewport.y + viewport.height &&
                box.y + box.height > viewport.y);
            const preset = buildPreset("familyTree", singleChildFamily(singleChild.generations,
                singleChild.foundingName, singleChild.birthYear), viewport, occupied);
            return { summary: `${singleChild.generations}-generation family tree starting with ${singleChild.foundingName} (born ${singleChild.birthYear}), with one child per couple.`,
                commands: preset.commands, sourceObjects: [] };
        }
        if (selected.length === 0 && wantsExampleFamilyTree(instruction)) {
            const occupied = existingObjects.map(visualBox).filter((box): box is LayoutBox =>
                box !== null && box.x < viewport.x + viewport.width &&
                box.x + box.width > viewport.x && box.y < viewport.y + viewport.height &&
                box.y + box.height > viewport.y);
            const preset = buildPreset("familyTree", exampleThreeGenerationFamily(), viewport, occupied);
            return { summary: "Three-generation example family tree with grandparents, parents, children, cousins, and shared family connections.",
                commands: preset.commands, sourceObjects: [] };
        }
        if (selected.length === 0 && wantsExtensiveFictionalFamily(instruction)) {
            const occupied = existingObjects.map(visualBox).filter((box): box is LayoutBox =>
                box !== null && box.x < viewport.x + viewport.width &&
                box.x + box.width > viewport.x && box.y < viewport.y + viewport.height &&
                box.y + box.height > viewport.y);
            const example = exampleExtensiveFamily();
            const preset = buildPreset("familyTree", example, viewport, occupied);
            return { summary: `A fictional ${example.people.length}-person family tree spanning five generations, with marriages, divorces, half-siblings, a stepchild, and an adoption.`,
                commands: preset.commands, sourceObjects: [] };
        }
        if (selected.length > 0 && wantsEmptyVerticalBranches(instruction)) {
            return addEmptyVerticalBranches(selected, viewport, existingObjects.length ? existingObjects : selected);
        }
        if (wantsCirclesBehind(instruction) && selected.length > 0) {
            const selectedText = selected.filter(object => object.type === "text");
            const durationText = selectedText.filter(object => object.type === "text" &&
                /\b\d+(?:\.\d+)?\s*(?:min(?:ute)?s?|h(?:ou)?rs?|days?)\b/i.test(object.text));
            const labels = /\b(duration|travel time|time label)s?\b/i.test(instruction) && durationText.length > 0
                ? durationText : selectedText;
            if (labels.length === 0) {
                throw appError(AppErrorCode.INVALID_INPUT, { details: "Select the travel-time text labels first." });
            }
            return {
                summary: `Placed ${labels.length} circle${labels.length === 1 ? "" : "s"} behind the selected text.`,
                commands: labels.map(target => ({
                    type: "createBoardObject",
                    boardObject: anchoredShape({ id: randomUUID(), type: "circle", x: 0, y: 0,
                        radius: 20, rotation: 0, fill: "#FFF4E8", stroke: "#F97316", strokeWidth: 2 }, target),
                    beforeObjectId: target.id,
                })),
                sourceObjects: structuredClone(selected),
            };
        }
        const context = JSON.stringify(selected.map(selectedContextObject));
        if (context.length > 100_000) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Selection is too large for one AI request" });
        }
        const selectedIds = new Set(selected.map(object => object.id));
        const occupied: LayoutBox[] = [...selected, ...existingObjects.filter(object => !selectedIds.has(object.id))]
            .map(visualBox).filter((box): box is LayoutBox => box !== null &&
                box.x < viewport.x + viewport.width && box.x + box.width > viewport.x &&
                box.y < viewport.y + viewport.height && box.y + box.height > viewport.y);
        if (occupied.length > 400) {
            throw appError(AppErrorCode.INVALID_INPUT, {
                details: "Too many objects in the planning area. Pan to a less crowded area and try again.",
            });
        }
        const prompt = [
            "You are a whiteboard layout assistant. Return 1-40 operations and set layoutMode to diagram or illustration. The summary is the message shown to the user in AI Chat: describe the specific board content you created or changed, naming the main subject and important labels, cities, branches, or sections. Avoid generic replies such as 'created a plan' or 'added shapes'.",
            "YouTube video URLs are board media: a text or textbox object whose entire text is one supported YouTube URL renders as a clickable thumbnail. Preserve the exact URL; do not replace it with a title, thumbnail URL, embed URL, or description. Use a link-only text object for a standalone video. If a preset field contains both a label and a YouTube URL, keep both in that field; the server adds a separate thumbnail card, so do not create a duplicate. Never translate or rewrite a YouTube URL. The client handles thumbnail loading and double-click playback; no API key or backend thumbnail request is needed.",
            ...(selected.length > 0 && wantsInPlaceObjectEdit(instruction)
                ? ["This request is to edit the selected existing objects in place. Return only update operations targeting selected IDs. Do not create any replacement objects."] : []),
            'Return one JSON object: {"summary":"brief description","operations":[{"action":"create","objectType":"card","ref":"idea-1","x":100,"y":100,"width":240,"height":110,"text":"First idea"},{"action":"create","objectType":"card","ref":"idea-2","x":420,"y":100,"width":240,"height":110,"text":"Second idea"},{"action":"connect","objectType":"connector","fromRef":"idea-1","toRef":"idea-2"}]}. Do not include markdown.',
            'For a requested table, use one create operation with objectType "table", columns as an array of 2-8 headings, rows as an array of 1-30 arrays with one string per column, optional footer as one more row, and optional title. Example: {"action":"create","objectType":"table","title":"Trip plan","columns":["Day","City","Activities","Transportation","Estimated Cost"],"rows":[["1","Tallinn","Old Town","Walk","Approx. €80"]],"footer":["Total","","","","Approx. €80"]}. The server aligns and draws all cells. Include one row for every requested day; do not omit days to make the table shorter. For a table itinerary, put route and budget details in its cells; do not add separate cards unless explicitly requested.',
            'For a requested timeline, use one create operation with objectType "timeline", optional title, and items: [{"when":"Day 1","label":"Start","detail":"Short description"}]. Use 1-30 items, preserving every requested day or event. The server draws the event cards, nodes and connecting spine.',
            'For a requested route map, use one create operation with objectType "route", optional title, stops: [{"label":"Tallinn","detail":"Optional note","ref":"stop-1"},{"label":"Riga","ref":"stop-2"}], and legs: [{"mode":"Bus","duration":"Approx. 4 h"}]. Use 2-30 stops and exactly one leg between each consecutive pair. For a day-by-day trip with a new place each day, include exactly one distinct stop for every day in order, and all intervening legs. The server places stops in compact alternating rows and draws short pencil-style arrows. Use this preset instead of many separate card and connector operations.',
            'For an explicitly requested ASCII tree, use one create operation with objectType "tree" and a nested root object. Example: {"action":"create","objectType":"tree","root":{"label":"Build Portfolio Website","children":[{"label":"Planning","children":[{"label":"Define goals"}]}]}}. Supply labels and children only; do not write ASCII connectors yourself. The server generates aligned ├──, └── and │ characters in monospace. Use at most nine levels, twelve children per node and 200 nodes total. For a visual tree, use the hierarchy or binaryTree preset instead.',
            'For a visual hierarchy, use one create operation with objectType "hierarchy" and a nested root object. Example: {"action":"create","objectType":"hierarchy","root":{"label":"Main goal","children":[{"label":"Planning","children":[{"label":"Define goals"}]}]}}. The server lays out editable nodes top to bottom and connects every parent to its children. Use at most nine levels, 95 nodes, and 12 children per node. Preserve the requested order of children. Use objectType "tree" only when the user explicitly asks for ASCII tree characters or one text object.',
            'For a family tree, use one create operation with objectType "familyTree", people: [{"ref":"grandfather","name":"Grandfather","generation":1},{"ref":"grandmother","name":"Grandmother","generation":1},{"ref":"father","name":"Father","generation":2},{"ref":"mother","name":"Mother","generation":2},{"ref":"child","name":"Child","generation":3}], families: [{"parents":["grandfather","grandmother"],"children":["father"]},{"parents":["father","mother"],"children":["child"]}]. Supply three generations (1, 2, 3), partners together as parents, and child references. For an unspecified example, include grandparents on both sides, multiple parents or aunts/uncles, and multiple children or cousins; avoid a sparse three-person chain. The server creates generation rows, partner links and shared parent-to-child branches. Do not use a generic hierarchy or graph for a family tree.',
            'For a detailed or multigenerational family tree, use one familyTree create operation with people: [{"ref":"a","name":"Unique full name","birthYear":1950,"deathYear":2020,"generation":1}], unions: [{"partners":["a","b"],"status":"married","startYear":1970}], parentChild: [{"parent":"a","child":"c","kind":"biological"}]. Use 3–8 generation rows and up to 80 people. Include a founding couple and connect every person through unions or parent-child links. Every person needs a unique name, reference, birth year, and generation; death year is optional for living people. Union status is married, divorced or widowed, with endYear for divorce or widowhood. Parent-child kind is biological, adopted or step. A half-sibling shares one biological parent; a stepchild uses a step link. Make years and parent ages plausible. Set showGenerationLabels:false when the user requests only names and no generation titles; set showDates:false if they request only full names; showLegend:false hides relationship labels. This schema preserves every editable person and renders distinct relationship lines. For an extensive request include many branches of unequal depth, not a short chain. Use this detailed schema instead of the simple three-generation families schema.',
            'For a complete binary number-guessing decision tree, use one create operation with objectType "binaryTree", start and end as inclusive whole-number bounds. Example: {"action":"create","objectType":"binaryTree","start":1,"end":31}. The server recursively divides each range into lower and upper halves, creates every leaf, labels each range and leaf, and connects them. Do not list the nodes yourself or truncate the tree. The range can contain up to 64 numbers.',
            'For a general directed diagram, use one create operation with objectType "graph", nodes as [{"ref":"a","label":"Start"},{"ref":"b","label":"Next"}], edges as [{"from":"a","to":"b","label":"Yes"}], and optional direction "top-down" or "left-right". The server positions up to 60 named nodes and 70 unique edges, checks references, and connects them; cycles are allowed. Edge labels are optional. Use this for diagrams that are not a table, route, timeline, mind map, family tree or strict hierarchy. Do not supply individual coordinates or separate connector operations.',
            'For a mind map, use exactly one create operation with objectType "mindmap", center as the central label, and branches as an array of 2-20 objects with label and topics (1-12 informative strings per branch, up to 160 characters each). Example: {"action":"create","objectType":"mindmap","center":"Web Development","branches":[{"label":"Frontend","topics":["HTML: page structure","CSS: visual styling","JavaScript: interaction"]},{"label":"Backend","topics":["APIs: service interfaces","Authentication: user access","Servers: request handling"]}]}. The server sizes nodes to their text, spaces branches to fit their topic groups, and draws color-coded curved connections. Preserve every explicitly requested main branch and characteristic. Include a concise concrete fact in each topic, rather than a bare category name; do not omit a requested category to make the map shorter. For a Solar System map with one branch per planet, use exactly the eight planets Mercury, Venus, Earth, Mars, Jupiter, Saturn, Uranus and Neptune as main branches. Give each planet separate topics for composition, atmosphere, moons, temperature, orbit and notable features, with a fact in each. Do not add the Sun as a ninth planet. Do not add separate cards, circles, arrows, or connector operations for this mind map.',
            "Prefer card operations for labeled content. A card becomes a rectangle with separate centered text on top. You may also add text to a rectangle, circle, or triangle operation; the server makes a separate text object on top. Use textbox only when the user explicitly asks for a sticky note. Plain text and standalone arrows are also available when appropriate.",
            "Every operation needs action and objectType. Create card operations need a nonempty text label and a unique ref. Connector operations need fromRef and toRef, referring to created refs or selected object IDs. Do not supply raw arrow geometry for connections; the server computes it from endpoints.",
            "When a preset does not fit the request, use individual cards and connectors. For travel legs include the transport mode and mark uncertain times as approximate. Do not invent exact prices or travel times.",
            "For drawings of one cohesive subject, such as a cat, set layoutMode to illustration. Place parts in their actual relative positions with overlap where needed: attach head, ears, legs and tail to the body. The server will scale and move the whole illustration as one group, preserving those positions. For diagrams and plans, set layoutMode to diagram.",
            "When the user asks to place a shape behind selected content, create it with anchorId equal to the selected object's ID and placement behind. The server centers and sizes the shape on that object and inserts it behind the object. Never anchor to an unselected ID.",
            "For a standalone arrow, use objectType arrow; rotation 0 means pointing right, and the server will convert it to the board's orientation.",
            "Other optional fields: targetId, x, y, width, height, radius, rotation, text, fill, background, stroke, strokeWidth, fontSize. Use only fields appropriate for that object type.",
            "The selected objects below are the ONLY existing board objects you may read or update.",
            "If selection is empty, create from scratch in the planning region. Do not update anything.",
            "When selected objects exist, update them only if the user clearly asks to change them; otherwise create nearby objects.",
            "For update operations, set targetId to an exact selected ID and include only fields to change.",
            "For create operations, give the intended reading order and rough x/y positions. The server will align and fit new shapes inside the planning region before creating connectors. This region may be larger than the user's current screen; the client will frame the result for preview. Rectangles, cards, text, sticky notes, triangles and arrows use top-left x/y; circles use center x/y. Rotation is radians (15 degrees is 0.262 radians). Keep width and height at least 20, radius at least 10, and font size between 10 and 256.",
            "Use hex colors. Prefer navy #1E3A5F, orange #F97316 and light fills. Never invent existing object IDs or delete objects.",
            `Planning region (world coordinates): ${JSON.stringify(viewport)}`,
            `Selected objects: ${context}`,
            `User instruction: ${instruction}`,
        ].join("\n");

        const deadline = Date.now() + AI_MODEL_TIMEOUT_MS;
        const validateResponse = (raw: string, finishReason?: string) => {
        let parsed: unknown;
        try { parsed = JSON.parse(raw); }
        catch { throw appError(AppErrorCode.INVALID_STATE, {
            details: "Gemini returned invalid JSON", context: { finishReason, rawLength: raw.length },
        }); }
        const result = parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? parsed as { summary?: unknown; operations?: unknown; layoutMode?: unknown } : {};
        const operations = Array.isArray(parsed) ? parsed : result.operations;
        if (!Array.isArray(operations)) {
            throw appError(AppErrorCode.INVALID_INPUT, {
                details: "Gemini returned an unsupported proposal format", context: { finishReason, rawLength: raw.length },
            });
        }
        if (operations.length < 1) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini returned no board changes" });
        }
        if (operations.length > 40) {
            throw appError(AppErrorCode.INVALID_INPUT, {
                details: "Proposal is too large. Request fewer steps or split it.",
                context: { operationCount: operations.length, finishReason },
            });
        }
        if (selected.length > 0 && wantsInPlaceObjectEdit(instruction) &&
            operations.some((operation: ModelOperation) => operation?.action !== "update")) {
            throw appError(AppErrorCode.INVALID_INPUT, {
                details: "AI proposed new objects instead of editing the selection. Please try again.",
            });
        }
        const summary = typeof result.summary === "string" && result.summary.trim()
            ? result.summary.trim().slice(0, 500) : `Preview with ${operations.length} steps`;
        const presetOperations = operations.filter((rawOperation: unknown) =>
            PRESET_TYPES.includes((rawOperation as ModelOperation)?.objectType as PresetType));
        if (selected.length === 0 && /\bfamily\s+tree\b/i.test(instruction) &&
            !presetOperations.some((rawOperation: unknown) =>
                (rawOperation as ModelOperation).objectType === "familyTree")) {
            throw appError(AppErrorCode.INVALID_INPUT, {
                details: "AI did not include family relationships. Try the family tree request again.",
            });
        }
        const useSketchConnectors = /\b(travel|trip|itinerary|journey|tour)\b/i.test(instruction);
        const hasConnectors = operations.some((rawOperation: unknown) => {
            const operation = rawOperation as ModelOperation;
            return operation?.objectType === "connector" ||
                (operation?.objectType === "arrow" && !!operation.fromRef && !!operation.toRef);
        });
        const illustrationMode = presetOperations.length === 0 && (result.layoutMode === "illustration" ||
            (selected.length === 0 && !hasConnectors &&
                /\b(cat|dog|animal|character|mascot|portrait|house|tree|person)\b|\billustrat(?:ion|e)\b|\bpicture\b/i.test(instruction) &&
                operations.filter((rawOperation: unknown) => (rawOperation as ModelOperation)?.action === "create").length > 1));
        const selectedById = new Map(selected.map(object => [object.id, object]));
        const resolved = new Map(selectedById);
        const commands: EditorCommand[] = [];
        for (const rawOperation of presetOperations) {
            const operation = rawOperation as ModelOperation;
            const presetType = operation.objectType === "tree" &&
                !/\b(?:ASCII|monospace)\b|[├└│]/i.test(instruction)
                ? "hierarchy" : operation.objectType as PresetType;
            if (selected.length === 0) validateTripLength(instruction, presetType, operation);
            const preset = buildPreset(presetType, operation, viewport, occupied);
            if (operation.ref !== undefined) {
                if (typeof operation.ref !== "string" || !operation.ref.trim() || resolved.has(operation.ref)) {
                    throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini used an invalid or duplicate reference" });
                }
                resolved.set(operation.ref, preset.primary);
            }
            for (const [ref, object] of preset.refs) {
                if (!ref.trim() || resolved.has(ref)) {
                    throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini used an invalid or duplicate reference" });
                }
                resolved.set(ref, object);
            }
            commands.push(...preset.commands);
            if (commands.length > MAX_AI_COMMANDS) throw appError(AppErrorCode.INVALID_INPUT, {
                details: "Preset exceeds the board object limit. Request fewer items.",
            });
        }
        const headingCount = selected.length === 0 ? operations.filter((rawOperation: unknown) => {
            const operation = rawOperation as ModelOperation;
            return operation?.action === "create" && operation.objectType === "text";
        }).length : 0;
        const headerHeight = headingCount > 0 ? Math.min(viewport.height * 0.24, headingCount * 72, 160) : 0;
        const layoutViewport = { ...viewport, y: viewport.y + headerHeight, height: viewport.height - headerHeight };
        const layoutRequests: LayoutRequest[] = operations.flatMap((rawOperation: unknown) => {
            const operation = rawOperation as ModelOperation;
            if (!operation || operation.action !== "create" ||
                operation.anchorId !== undefined ||
                operation.objectType === "text" || operation.objectType === "arrow" ||
                operation.objectType === "connector" ||
                !["card", "rectangle", "circle", "triangle", "textbox"].includes(operation.objectType)) return [];
            const radius = typeof operation.radius === "number" && Number.isFinite(operation.radius) ? operation.radius : 60;
            return [{
                x: typeof operation.x === "number" && Number.isFinite(operation.x) ? operation.x : viewport.x,
                y: typeof operation.y === "number" && Number.isFinite(operation.y) ? operation.y : viewport.y,
                width: operation.objectType === "circle" ? radius * 2
                    : typeof operation.width === "number" && Number.isFinite(operation.width) ? operation.width : 220,
                height: operation.objectType === "circle" ? radius * 2
                    : typeof operation.height === "number" && Number.isFinite(operation.height) ? operation.height : 100,
            }];
        });
        const layoutSlots = illustrationMode ? [] : planLayout(layoutViewport, occupied, layoutRequests, hasConnectors);
        if (!layoutSlots) {
            throw appError(AppErrorCode.INVALID_INPUT, {
                details: "Not enough free space for this layout. Pan to a clearer area or request fewer objects.",
            });
        }
        const connectors: ModelOperation[] = [];
        let headingIndex = 0;
        for (const rawOperation of operations) {
            const operation = rawOperation as ModelOperation;
            if (!operation || typeof operation !== "object" ||
                (operation.action !== "create" && operation.action !== "update" && operation.action !== "connect")) {
                throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini proposed an unsupported action" });
            }
            if (PRESET_TYPES.includes(operation.objectType as PresetType)) continue;
            if (operation.action === "connect" || (operation.action === "create" &&
                (operation.objectType === "connector" || (operation.objectType === "arrow" && operation.fromRef && operation.toRef)))) {
                if (operation.objectType !== "connector" && operation.objectType !== "arrow") {
                    throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini proposed an invalid connector" });
                }
                connectors.push(operation);
                continue;
            }
            if (operation.action === "create") {
                if (operation.objectType !== "card" && !SHAPE_TYPES.includes(operation.objectType as ShapeType)) {
                    throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini proposed an unsupported shape" });
                }
                if (operation.ref !== undefined &&
                    (typeof operation.ref !== "string" || !operation.ref.trim() || resolved.has(operation.ref))) {
                    throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini used an invalid or duplicate reference" });
                }
                if (operation.anchorId !== undefined) {
                    if (operation.placement !== "behind" || typeof operation.anchorId !== "string") {
                        throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini proposed an invalid anchor" });
                    }
                    const target = selectedById.get(operation.anchorId);
                    if (!target) throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini anchored to an unselected object" });
                    const shape = anchoredShape(createObject(operation as ModelOperation & { objectType: ShapeType }, viewport), target);
                    commands.push({ type: "createBoardObject", boardObject: shape, beforeObjectId: target.id });
                    if (operation.ref) resolved.set(operation.ref, shape);
                    continue;
                }
                const hasShapeLabel = typeof operation.text === "string" && !!operation.text.trim() &&
                    (operation.objectType === "rectangle" || operation.objectType === "circle" || operation.objectType === "triangle");
                if (operation.objectType === "card" || hasShapeLabel) {
                    const label = text(operation.text).trim();
                    if (!label) throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini proposed an empty card" });
                    const shapeType: ShapeType = operation.objectType === "card" ? "rectangle" : operation.objectType as ShapeType;
                    const slot = illustrationMode ? undefined : layoutSlots.shift();
                    if (!illustrationMode && !slot) throw appError(AppErrorCode.INVALID_INPUT, { details: "AI layout failed" });
                    const created = createObject({ ...operation, objectType: shapeType }, viewport);
                    const shape = slot ? fitObjectToSlot(created, slot) : created;
                    if (shape.type !== "rectangle" && shape.type !== "circle" && shape.type !== "triangle") {
                        throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini proposed an unsupported labeled shape" });
                    }
                    const caption = makeShapeLabel(shape, label, operation.fontSize);
                    commands.push({ type: "createBoardObject", boardObject: shape },
                        { type: "createBoardObject", boardObject: caption });
                    const box = visualBox(shape);
                    if (!illustrationMode && box) occupied.push(box);
                    if (operation.ref) resolved.set(operation.ref, shape);
                } else {
                    const created = orientStandaloneArrow(createObject(operation as ModelOperation & { objectType: ShapeType }, viewport));
                    if (useSketchConnectors && created.type === "arrow") {
                        const compactGuide = { ...created, width: Math.min(105, created.width), height: 20,
                            x: created.x + (created.width - Math.min(105, created.width)) / 2 };
                        const placedGuide = placeObject(compactGuide, occupied, viewport);
                        if (placedGuide.type !== "arrow") throw appError(AppErrorCode.INVALID_INPUT, {
                            details: "AI could not place a route arrow",
                        });
                        const sketch = makeSketchConnector(placedGuide);
                        commands.push({ type: "createBoardObject", boardObject: sketch });
                        if (operation.ref) resolved.set(operation.ref, sketch);
                        continue;
                    }
                    const slot = illustrationMode || created.type === "text" || created.type === "arrow"
                        ? undefined : layoutSlots.shift();
                    if (!illustrationMode && created.type !== "text" && created.type !== "arrow" && !slot) {
                        throw appError(AppErrorCode.INVALID_INPUT, { details: "AI layout failed" });
                    }
                    const placed = slot ? fitObjectToSlot(created, slot)
                        : illustrationMode ? created
                        : created.type === "text" && headingCount > 0
                            ? placeHeading(created, viewport, headingIndex++, headingCount, headerHeight)
                            : created.type === "text" ? created : placeObject(created, occupied, viewport);
                    commands.push({ type: "createBoardObject", boardObject: placed });
                    if (slot) {
                        const box = visualBox(placed);
                        if (box) occupied.push(box);
                    }
                    if (operation.ref) resolved.set(operation.ref, placed);
                }
                continue;
            }
            if (!SHAPE_TYPES.includes(operation.objectType as ShapeType)) {
                throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini proposed an unsupported edit" });
            }
            const target = selectedById.get(operation.targetId ?? "");
            if (!target) throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini targeted an unselected object" });
            const command = updateObject(operation, target);
            commands.push(command);
            if (command.type === "updateBoardObject") {
                resolved.set(target.id, { ...resolved.get(target.id), ...command.updates } as BoardObject);
            }
        }
        if (illustrationMode) {
            const created = commands.flatMap(command => command.type === "createBoardObject" ? [command.boardObject] : []);
            const fitted = fitIllustration(created, viewport, occupied);
            if (!fitted) throw appError(AppErrorCode.INVALID_INPUT, {
                details: "Not enough free space for this illustration. Pan to a clearer area and try again.",
            });
            const byId = new Map(fitted.map(object => [object.id, object]));
            for (let index = 0; index < commands.length; index++) {
                const command = commands[index];
                if (command?.type === "createBoardObject") {
                    commands[index] = { ...command, boardObject: byId.get(command.boardObject.id)! };
                }
            }
            for (const [ref, object] of resolved) {
                const replacement = byId.get(object.id);
                if (replacement) resolved.set(ref, replacement);
            }
        }
        const connectorCommands: EditorCommand[] = connectors.flatMap(operation => {
            const from = resolved.get(operation.fromRef ?? "");
            const to = resolved.get(operation.toRef ?? "");
            if (!from || !to || from.id === to.id) {
                throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini connected unknown or identical objects" });
            }
            const arrow = connectObjects(from, to,
                color(operation.fill, "#F97316"), color(operation.stroke, "#1E3A5F"));
            if (!arrow) throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini placed connected objects too close together" });
            const label = operation.text === undefined ? "" : text(operation.text).trim();
            const connector = useSketchConnectors ? makeSketchConnector(arrow) : arrow;
            return label ? [
                { type: "createBoardObject", boardObject: connector },
                { type: "createBoardObject", boardObject: makeConnectorLabel(arrow, label, viewport, occupied) },
            ] : [{ type: "createBoardObject", boardObject: connector }];
        });
        if (connectorCommands.length + commands.length > MAX_AI_COMMANDS) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini proposed too many board objects" });
        }
        return { summary, commands: [...connectorCommands, ...commands], sourceObjects: structuredClone(selected) };
        };

        const firstResponse = await requestAiModel(prompt, process.env, deadline - Date.now());
        try {
            return validateResponse(firstResponse.raw, firstResponse.finishReason);
        } catch (error) {
            if (!(error instanceof AppException) || error.code !== AppErrorCode.INVALID_INPUT ||
                deadline - Date.now() < 2_000) throw error;
            const feedback = (error.details ?? "The operations did not pass board validation").slice(0, 500);
            const repairPrompt = `${prompt}\n\nYour previous JSON proposal was rejected by the board validator: ${feedback}. ` +
                "Return a complete corrected JSON proposal for the same user instruction. " +
                "Preserve the requested content and follow all schema, reference, size, and layout rules above. " +
                "Return JSON only, with no explanation.";
            const corrected = await requestAiModel(repairPrompt, process.env, deadline - Date.now());
            return validateResponse(corrected.raw, corrected.finishReason);
        }
    }
}
