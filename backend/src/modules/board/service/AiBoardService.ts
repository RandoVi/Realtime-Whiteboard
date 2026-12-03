import { Injectable } from "@nestjs/common";
import { randomUUID } from "crypto";
import type { BoardObject, EditorCommand } from "@whiteboard/common";
import { appError, AppErrorCode } from "../../../lib/errors/app.exception";
import { connectObjects, fitIllustration, fitObjectToSlot, makeConnectorLabel, makeShapeLabel, makeSketchConnector, placeObject, planLayout, visualBox,
    type LayoutBox, type LayoutRequest } from "./AiLayout";

export type AiViewport = { x: number; y: number; width: number; height: number };

type ShapeType = "text" | "textbox" | "rectangle" | "circle" | "triangle" | "arrow";
type ModelOperation = {
    action: "create" | "update" | "connect";
    objectType: ShapeType | "card" | "connector";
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
};

export type AiProposal = {
    summary: string;
    commands: EditorCommand[];
    sourceObjects: BoardObject[];
};

const SHAPE_TYPES: ShapeType[] = ["text", "textbox", "rectangle", "circle", "triangle", "arrow"];
const NUMBER_FIELDS = ["x", "y", "width", "height", "radius", "rotation", "strokeWidth", "fontSize"] as const;
const COLOR_FIELDS = ["fill", "background", "stroke"] as const;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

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
    const width = boundedNumber(operation.width, 220, 20, 2000, "width");
    const height = boundedNumber(operation.height, 100, 20, 2000, "height");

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
    return /\b(add|put|place|move|edit|change|resize|rotate|remove|delete)\b/i.test(instruction) &&
        /\b(behind|around|next to|above|below|on top of|existing|selected|current|those|these|them|it)\b/i.test(instruction);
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
        const key = process.env.GEMINI_API_KEY;
        if (!key) throw appError(AppErrorCode.INVALID_STATE, { details: "GEMINI_API_KEY is not configured" });

        const context = JSON.stringify(selected);
        if (context.length > 40_000) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Selection is too large for one AI request" });
        }
        const selectedIds = new Set(selected.map(object => object.id));
        const occupied: LayoutBox[] = [...selected, ...existingObjects.filter(object => !selectedIds.has(object.id))]
            .map(visualBox).filter((box): box is LayoutBox => box !== null &&
                box.x < viewport.x + viewport.width && box.x + box.width > viewport.x &&
                box.y < viewport.y + viewport.height && box.y + box.height > viewport.y);
        if (occupied.length > 200) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Too many objects in view. Zoom in and try again." });
        }
        const prompt = [
            "You are a whiteboard layout assistant. Return a brief summary and 1-40 operations. Also set layoutMode to diagram or illustration.",
            'Return one JSON object: {"summary":"brief description","operations":[{"action":"create","objectType":"card","ref":"idea-1","x":100,"y":100,"width":240,"height":110,"text":"First idea"},{"action":"create","objectType":"card","ref":"idea-2","x":420,"y":100,"width":240,"height":110,"text":"Second idea"},{"action":"connect","objectType":"connector","fromRef":"idea-1","toRef":"idea-2"}]}. Do not include markdown.',
            "Prefer card operations for labeled content. A card becomes a rectangle with separate centered text on top. You may also add text to a rectangle, circle, or triangle operation; the server makes a separate text object on top. Use textbox only when the user explicitly asks for a sticky note. Plain text and standalone arrows are also available when appropriate.",
            "Every operation needs action and objectType. Create card operations need a nonempty text label and a unique ref. Connector operations need fromRef and toRef, referring to created refs or selected object IDs. Do not supply raw arrow geometry for connections; the server computes it from endpoints.",
            "For routes or timelines, create one card per stop and one connector per leg in travel order. Put a short travel-time label in each connector's text field; include the transport mode and mark uncertain times as approximate. Do not add a separate text object for every travel time. Travel connectors become short pencil-style arrows rather than stretched filled shapes.",
            "For drawings of one cohesive subject, such as a cat, set layoutMode to illustration. Place parts in their actual relative positions with overlap where needed: attach head, ears, legs and tail to the body. The server will scale and move the whole illustration as one group, preserving those positions. For diagrams and plans, set layoutMode to diagram.",
            "When the user asks to place a shape behind selected content, create it with anchorId equal to the selected object's ID and placement behind. The server centers and sizes the shape on that object and inserts it behind the object. Never anchor to an unselected ID.",
            "For a standalone arrow, use objectType arrow; rotation 0 means pointing right, and the server will convert it to the board's orientation.",
            "Other optional fields: targetId, x, y, width, height, radius, rotation, text, fill, background, stroke, strokeWidth, fontSize. Use only fields appropriate for that object type.",
            "The selected objects below are the ONLY existing board objects you may read or update.",
            "If selection is empty, create from scratch in the viewport. Do not update anything.",
            "When selected objects exist, update them only if the user clearly asks to change them; otherwise create nearby objects.",
            "For update operations, set targetId to an exact selected ID and include only fields to change.",
            "For create operations, give the intended reading order and rough x/y positions. The server will align and fit new shapes inside the visible viewport before creating connectors. Rectangles, cards, text, sticky notes, triangles and arrows use top-left x/y; circles use center x/y. Rotation is radians (15 degrees is 0.262 radians). Keep width and height at least 20, radius at least 10, and font size between 10 and 256.",
            "Use hex colors. Prefer navy #1E3A5F, orange #F97316 and light fills. Never invent existing object IDs or delete objects.",
            `Viewport (world coordinates): ${JSON.stringify(viewport)}`,
            `Selected objects: ${context}`,
            `User instruction: ${instruction}`,
        ].join("\n");

        const model = process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify({
                contents: [{ parts: [{ text: prompt }] }],
                generationConfig: { responseMimeType: "application/json" },
            }),
            signal: AbortSignal.timeout(45_000),
        });
        if (!response.ok) {
            const providerError = await response.json().catch(() => null) as
                { error?: { status?: unknown } } | null;
            const providerCode = typeof providerError?.error?.status === "string" &&
                /^[A-Z_]{1,40}$/.test(providerError.error.status)
                ? providerError.error.status : undefined;
            throw appError(AppErrorCode.INVALID_STATE, {
                details: response.status === 429 ? "Gemini free-tier quota was reached" : `Gemini request failed (${response.status})`,
                context: { httpStatus: response.status, providerCode },
            });
        }
        const payload = await response.json() as { candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[] };
        const finishReason = payload.candidates?.[0]?.finishReason;
        const raw = payload.candidates?.[0]?.content?.parts?.map(part => part.text ?? "").join("");
        if (!raw) throw appError(AppErrorCode.INVALID_STATE, {
            details: "Gemini returned no proposal", context: { finishReason },
        });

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
        const summary = typeof result.summary === "string" && result.summary.trim()
            ? result.summary.trim().slice(0, 500) : `Preview with ${operations.length} steps`;
        const useSketchConnectors = /\b(travel|trip|itinerary|journey|tour)\b/i.test(instruction);
        const hasConnectors = operations.some((rawOperation: unknown) => {
            const operation = rawOperation as ModelOperation;
            return operation?.objectType === "connector" ||
                (operation?.objectType === "arrow" && !!operation.fromRef && !!operation.toRef);
        });
        const illustrationMode = result.layoutMode === "illustration" ||
            (selected.length === 0 && !hasConnectors &&
                /\b(cat|dog|animal|character|mascot|portrait|house|tree|person)\b|\billustrat(?:ion|e)\b|\bpicture\b/i.test(instruction) &&
                operations.filter((rawOperation: unknown) => (rawOperation as ModelOperation)?.action === "create").length > 1);
        const selectedById = new Map(selected.map(object => [object.id, object]));
        const resolved = new Map(selectedById);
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
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Not enough visible space for this layout. Zoom out and try again." });
        }
        const commands: EditorCommand[] = [];
        const connectors: ModelOperation[] = [];
        let headingIndex = 0;
        for (const rawOperation of operations) {
            const operation = rawOperation as ModelOperation;
            if (!operation || typeof operation !== "object" ||
                (operation.action !== "create" && operation.action !== "update" && operation.action !== "connect")) {
                throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini proposed an unsupported action" });
            }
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
                details: "Not enough visible space for this illustration. Zoom out and try again.",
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
        if (connectorCommands.length + commands.length > 80) {
            throw appError(AppErrorCode.INVALID_INPUT, { details: "Gemini proposed too many board objects" });
        }
        return { summary, commands: [...connectorCommands, ...commands], sourceObjects: structuredClone(selected) };
    }
}
