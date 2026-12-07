import { randomUUID } from "crypto";
import { findYoutubeVideos, getYoutubeVideo, withoutYoutubeVideos, type BoardObject, type CanvasText, type Circle, type EditorCommand, type Rectangle } from "@whiteboard/common";
import { appError, AppErrorCode } from "../../../lib/errors/app.exception";
import { connectObjects, fitIllustration, makeConnectorLabel, makeShapeLabel,
    makeSketchConnector, visualBox, type LayoutBox } from "./AiLayout";
import type { AiViewport } from "./AiBoardService";
import { buildBinaryTreePreset, buildFamilyTreePreset, buildGraphPreset,
    buildHierarchyPreset } from "./AiStructuredPresets";
import { buildExtendedFamilyTreePreset } from "./AiExtendedFamilyPreset";

export type PresetType = "table" | "timeline" | "route" | "tree" | "hierarchy" |
    "binaryTree" | "graph" | "familyTree" | "mindmap";
export type PresetResult = { commands: EditorCommand[]; primary: BoardObject; refs: Map<string, BoardObject> };

function invalid(detail: string): never {
    throw appError(AppErrorCode.INVALID_INPUT, { details: `Gemini proposed an invalid ${detail}` });
}

function record(value: unknown, name: string): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) invalid(name);
    return value as Record<string, unknown>;
}

function label(value: unknown, name: string, max = 180, allowEmpty = false): string {
    const string = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
    if (typeof string !== "string" || string.length > max || (!allowEmpty && !string.trim())) invalid(name);
    return string.trim();
}

function title(value: unknown): string | null {
    return value === undefined ? null : label(value, "preset title", 100);
}

function rectangle(x: number, y: number, width: number, height: number, fill: string,
    stroke = "#D4DCE6"): Rectangle {
    return { id: randomUUID(), type: "rectangle", x, y, width, height, rotation: 0,
        fill, stroke, strokeWidth: 1 };
}

function canvasText(value: string, x: number, y: number, width: number, height: number,
    fontSize = 15, fill = "#1E3A5F", fontWeight = 400): CanvasText {
    return { id: randomUUID(), type: "text", x, y, width, height, rotation: 0,
        text: value, fontSize, fontFamily: "Arial", fontWeight, fill };
}

function commands(objects: BoardObject[]): EditorCommand[] {
    return objects.map(boardObject => ({ type: "createBoardObject", boardObject }));
}

function fitGroup(objects: BoardObject[], viewport: AiViewport, occupied: LayoutBox[], name: string): BoardObject[] {
    const fitted = fitIllustration(objects, viewport, occupied);
    if (!fitted) throw appError(AppErrorCode.INVALID_INPUT, {
        details: `Not enough free space for this ${name}. Pan to a clearer area or request less content.`,
    });
    const boxes = fitted.map(visualBox).filter((box): box is LayoutBox => box !== null);
    if (boxes.length > 0) {
        const x = Math.min(...boxes.map(box => box.x));
        const y = Math.min(...boxes.map(box => box.y));
        occupied.push({ x, y,
            width: Math.max(...boxes.map(box => box.x + box.width)) - x,
            height: Math.max(...boxes.map(box => box.y + box.height)) - y });
    }
    return fitted;
}

function tableRow(value: unknown, columns: string[]): string[] {
    if (Array.isArray(value)) {
        if (value.length !== columns.length) invalid("table row");
        return value.map((cell, index) => label(cell, `table cell ${index + 1}`, 180, true));
    }
    const row = record(value, "table row");
    return columns.map(column => label(row[column], `table cell ${column}`, 180, true));
}

function columnWeight(value: string): number {
    if (/\b(day|date|number|#)\b/i.test(value)) return 0.75;
    if (/\b(activities|description|details|notes)\b/i.test(value)) return 2.4;
    if (/\b(transport|travel)\b/i.test(value)) return 1.8;
    if (/\b(cost|budget|price)\b/i.test(value)) return 1.4;
    return 1.2;
}

function estimatedLines(value: string, width: number, fontSize: number, name: string): number {
    if (getYoutubeVideo(value)) return 1;
    value = withoutYoutubeVideos(value);
    // Keep the estimate conservative: the client wraps text using actual canvas metrics.
    const capacity = Math.max(1, Math.floor((width - 28) / (fontSize * 0.75)));
    return value.split("\n").reduce((total, paragraph) => {
        let lines = 1;
        let used = 0;
        for (const word of paragraph.split(/\s+/)) {
            if (!word) continue;
            if (word.length > capacity) invalid(`${name} text; shorten a long word`);
            if (used && used + word.length + 1 > capacity) {
                lines++;
                used = word.length;
            } else used += word.length + (used ? 1 : 0);
        }
        return total + lines;
    }, 0);
}

function validateFittedText(objects: BoardObject[], name: string): void {
    for (const object of objects) {
        if (object.type !== "text") continue;
        if (getYoutubeVideo(object.text)) continue;
        const lines = estimatedLines(object.text, object.width, object.fontSize, name);
        const minimumHeight = 28 + lines * object.fontSize * 1.35;
        if (minimumHeight > object.height + 2) invalid(`${name} text; request shorter content`);
    }
}

function buildTable(input: Record<string, unknown>, viewport: AiViewport, occupied: LayoutBox[]): PresetResult {
    if (!Array.isArray(input.columns) || input.columns.length < 2 || input.columns.length > 8) invalid("table columns");
    const columns = input.columns.map((value, index) => label(value, `table column ${index + 1}`, 40));
    if (new Set(columns.map(column => column.toLowerCase())).size !== columns.length) invalid("duplicate table column");
    if (!Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > 30) invalid("table rows");
    const rows = input.rows.map(row => tableRow(row, columns));
    if (input.footer !== undefined) rows.push(tableRow(input.footer, columns));
    const heading = title(input.title);
    const objectCount = (rows.length + 1) * (columns.length + 1) + (heading ? 1 : 0);
    if (objectCount > 300) invalid("table size; use fewer rows or columns");

    const width = Math.max(900, Math.min(viewport.width >= 3000 ? 2400 : 1500,
        viewport.width - 120));
    const weights = columns.map(columnWeight);
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const widths = weights.map(weight => width * weight / totalWeight);
    const objects: BoardObject[] = [];
    let y = 0;
    if (heading) {
        objects.push(canvasText(heading, 0, 0, width, 54, 25, "#1E3A5F", 700));
        y = 64;
    }
    const addRow = (cells: string[], height: number, fill: string, textFill: string,
        fontWeight: number) => {
        const background = rectangle(0, y, width, height, fill, "#D4DCE6");
        objects.push(background);
        let x = 0;
        for (let index = 0; index < cells.length; index++) {
            objects.push(canvasText(cells[index]!, x + 8, y + 6, widths[index]! - 16,
                height - 12, 14, textFill, fontWeight));
            x += widths[index]!;
        }
        y += height;
    };
    addRow(columns, 60, "#1E3A5F", "#FFFFFF", 700);
    rows.forEach((row, index) => {
        const lines = Math.max(...row.map((cell, cellIndex) =>
            estimatedLines(cell, widths[cellIndex]!, 14, "table cell")));
        const height = Math.max(row.some(cell => getYoutubeVideo(cell)) ? 170 : 72,
            Math.min(190, 36 + lines * 20));
        if (36 + lines * 20 > 190) invalid("table cell text; shorten the content");
        const footer = input.footer !== undefined && index === rows.length - 1;
        addRow(row, height, footer ? "#FFE8D6" : index % 2 === 0 ? "#FFF8F1" : "#FFFFFF",
            "#1E3A5F", footer ? 700 : 400);
    });
    const fitted = fitGroup(objects, viewport, occupied, "table");
    validateFittedText(fitted, "table");
    return { commands: commands(fitted), primary: fitted[heading ? 1 : 0]!, refs: new Map() };
}

function buildTimeline(input: Record<string, unknown>, viewport: AiViewport,
    occupied: LayoutBox[]): PresetResult {
    if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 30) invalid("timeline items");
    const heading = title(input.title);
    const refs = new Map<string, BoardObject>();
    const objects: BoardObject[] = [];
    if (heading) objects.push(canvasText(heading, 90, 0, 780, 54, 25, "#1E3A5F", 700));
    const startY = heading ? 70 : 0;
    const nodes: string[] = [];
    for (let index = 0; index < input.items.length; index++) {
        const item = record(input.items[index], "timeline item");
        const when = item.when === undefined ? "" : label(item.when, "timeline date", 40);
        const name = label(item.label, "timeline label", 80);
        const detail = item.detail === undefined ? "" : label(item.detail, "timeline detail", 120);
        const content = [when && `${when} — ${name}`, !when && name, detail].filter(Boolean).join("\n");
        const y = startY + index * 148;
        const node: BoardObject = { id: randomUUID(), type: "circle", x: 65, y: y + 74,
            radius: 13, rotation: 0, fill: "#F97316", stroke: "#1E3A5F", strokeWidth: 2 };
        const card = rectangle(110, y + 8, 760, 132, index % 2 === 0 ? "#FFF8F1" : "#FFFFFF");
        objects.push(card, canvasText(content, 122, y + 17, 736, 114, 16, "#1E3A5F", 600), node);
        nodes.push(node.id);
        if (item.ref !== undefined) {
            const ref = label(item.ref, "timeline reference", 80);
            if (refs.has(ref)) invalid("duplicate timeline reference");
            refs.set(ref, card);
        }
    }
    const fitted = fitGroup(objects, viewport, occupied, "timeline");
    validateFittedText(fitted, "timeline");
    const byId = new Map(fitted.map(object => [object.id, object]));
    const fittedNodes = nodes.map(id => byId.get(id)).filter((object): object is Circle => !!object && object.type === "circle");
    const spine: BoardObject[] = fittedNodes.length < 2 ? [] : [{
        id: randomUUID(), type: "stroke", stroke: "#F97316", strokeWidth: 3,
        points: fittedNodes.map(node => ({ x: node.x, y: node.y })),
    }];
    for (const [ref, card] of refs) refs.set(ref, byId.get(card.id)!);
    return { commands: commands([...spine, ...fitted]), primary: fitted[heading ? 1 : 0]!, refs };
}

function buildRoute(input: Record<string, unknown>, viewport: AiViewport, occupied: LayoutBox[]): PresetResult {
    if (!Array.isArray(input.stops) || input.stops.length < 2 || input.stops.length > 30) invalid("route stops");
    if (!Array.isArray(input.legs) || input.legs.length !== input.stops.length - 1) invalid("route legs");
    const heading = title(input.title);
    const refs = new Map<string, BoardObject>();
    const columns = Math.min(7, Math.ceil(Math.sqrt(input.stops.length * 1.6)));
    const groupWidth = columns * 300 + (columns - 1) * 100;
    const rawCards: Rectangle[] = [];
    const headingNode = heading ? canvasText(heading, 0, 0, groupWidth, 60, 25, "#1E3A5F", 700) : null;
    for (let index = 0; index < input.stops.length; index++) {
        const stop = record(input.stops[index], "route stop");
        label(stop.label, "route stop label", 80);
        if (stop.detail !== undefined) label(stop.detail, "route stop detail", 160);
        const row = Math.floor(index / columns);
        const position = index % columns;
        const column = row % 2 === 0 ? position : columns - 1 - position;
        rawCards.push(rectangle(column * 400, (heading ? 90 : 0) + row * 270,
            300, 160, "#FFF8F1"));
    }
    const fitted = fitGroup([...(headingNode ? [headingNode] : []), ...rawCards],
        viewport, [...occupied], "route");
    const cards = fitted.slice(headingNode ? 1 : 0);
    if (cards.some(card => card.type !== "rectangle")) invalid("route geometry");
    const routeCards = cards as Rectangle[];
    const labels: BoardObject[] = headingNode ? [fitted[0]!] : [];
    if (headingNode) {
        const box = visualBox(fitted[0]!);
        if (box) occupied.push(box);
    }
    for (let index = 0; index < input.stops.length; index++) {
        const stop = record(input.stops[index], "route stop");
        const name = label(stop.label, "route stop label", 80);
        const detail = stop.detail === undefined ? "" : label(stop.detail, "route stop detail", 160);
        const card = routeCards[index]!;
        labels.push(makeShapeLabel(card, detail ? `${name}\n${detail}` : name, 18));
        const box = visualBox(card);
        if (box) occupied.push(box);
        if (stop.ref !== undefined) {
            const ref = label(stop.ref, "route reference", 80);
            if (refs.has(ref)) invalid("duplicate route reference");
            refs.set(ref, card);
        }
    }
    const connectors: BoardObject[] = [];
    for (let index = 0; index < input.legs.length; index++) {
        const leg = record(input.legs[index], "route leg");
        const mode = label(leg.mode, "route transport mode", 40);
        const duration = leg.duration === undefined ? "" : label(leg.duration, "route duration", 50);
        const guide = connectObjects(routeCards[index]!, routeCards[index + 1]!, "#F97316", "#1E3A5F");
        if (!guide) invalid("route placement; stops are too close together");
        connectors.push(makeSketchConnector(guide));
        connectors.push(makeConnectorLabel(guide, duration ? `${mode} · ${duration}` : mode, viewport, occupied));
    }
    validateFittedText(labels, "route");
    return { commands: commands([...connectors, ...routeCards, ...labels]), primary: routeCards[0]!, refs };
}

type TreeLine = { text: string; depth: number };

function treeLines(value: unknown): TreeLine[] {
    const lines: TreeLine[] = [];
    const visit = (rawNode: unknown, prefix: string, last: boolean, depth: number) => {
        if (depth > 8 || lines.length >= 200) invalid("tree size; use at most nine levels and 200 nodes");
        const node = record(rawNode, "tree node");
        const name = label(node.label, "tree node label", 180);
        if (/[\r\n\t]/.test(name)) invalid("tree node label; use one line per node");
        lines.push({ text: depth === 0 ? name : `${prefix}${last ? "└──" : "├──"} ${name}`, depth });
        const children = node.children === undefined ? [] : node.children;
        if (!Array.isArray(children) || children.length > 12) invalid("tree children");
        for (let index = 0; index < children.length; index++) {
            visit(children[index], depth === 0 ? "" : `${prefix}${last ? "    " : "│   "}`,
                index === children.length - 1, depth + 1);
        }
    };
    visit(value, "", true, 0);
    return lines;
}

function buildTree(input: Record<string, unknown>, viewport: AiViewport, occupied: LayoutBox[]): PresetResult {
    const lines = treeLines(input.root);
    const fontSize = 16;
    const lineHeight = 22;
    const charWidth = fontSize * 0.66;
    const longest = Math.max(...lines.map(line => line.text.length));
    const panelWidth = Math.max(420, 72 + longest * charWidth);
    const panelHeight = 48 + lines.length * lineHeight;
    const content = lines.map(line => line.text).join("\n");
    const tree = canvasText(content, 0, 0, panelWidth, panelHeight, fontSize, "#1E3A5F");
    tree.fontFamily = "monospace";
    tree.textAlign = "left";
    tree.background = "#FFF8F1";
    let offset = 0;
    tree.runs = [];
    for (const line of lines) {
        tree.runs.push({ start: offset, end: offset + line.text.length,
            fill: line.depth === 1 ? "#F97316" : "#1E3A5F",
            fontWeight: line.depth <= 1 ? 700 : 400 });
        offset += line.text.length + 1;
    }
    const fitted = fitGroup([tree], viewport, occupied, "tree");
    const result = fitted[0];
    if (result?.type !== "text" || result.fontSize * 1.35 * lines.length + 24 > result.height + 2 ||
        longest * result.fontSize * 0.66 + 24 > result.width + 2) {
        invalid("tree text; pan to a clearer area or request fewer nodes");
    }
    return { commands: commands(fitted), primary: result, refs: new Map() };
}

const MINDMAP_COLORS = [
    { line: "#F97316", fill: "#FFF1E6" },
    { line: "#0F766E", fill: "#E7F5F1" },
    { line: "#7C3AED", fill: "#F1ECFF" },
    { line: "#0369A1", fill: "#EAF5FB" },
    { line: "#BE185D", fill: "#FCEAF2" },
    { line: "#15803D", fill: "#E9F7EC" },
    { line: "#78350F", fill: "#F6EDE6" },
    { line: "#9A6700", fill: "#FFF5D9" },
] as const;
const MAX_MINDMAP_BRANCHES = 20;
const MAX_MINDMAP_TOPICS_PER_BRANCH = 12;

function mindmapCurve(start: { x: number; y: number },
    end: { x: number; y: number }): { x: number; y: number }[] {
    const bend = (end.x - start.x) * 0.52;
    const points = Array.from({ length: 11 }, (_, index) => {
        const t = index / 10;
        const inverse = 1 - t;
        const x = inverse ** 3 * start.x + 3 * inverse ** 2 * t * (start.x + bend) +
            3 * inverse * t ** 2 * (end.x - bend) + t ** 3 * end.x;
        const y = inverse ** 3 * start.y + 3 * inverse ** 2 * t * start.y +
            3 * inverse * t ** 2 * end.y + t ** 3 * end.y;
        return { x, y };
    });
    return points;
}

function mindmapNode(value: string, kind: "root" | "branch" | "topic", fill: string,
    stroke: string): CanvasText {
    const video = getYoutubeVideo(value);
    const fontSize = kind === "root" ? 25 : kind === "branch" ? 21 : 18;
    const minimumWidth = kind === "root" ? 280 : kind === "branch" ? 220 : 190;
    const maximumWidth = kind === "root" ? 500 : kind === "branch" ? 400 : 430;
    const longestWord = Math.max(...value.split(/\s+/).map(word => word.length));
    const width = Math.min(maximumWidth, Math.max(video ? 300 : minimumWidth,
        Math.ceil(value.length * fontSize * 0.6 + 38),
        Math.ceil(longestWord * fontSize * 0.76 + 38)));
    const capacity = Math.max(1, Math.floor((width - 28) / (fontSize * 0.75)));
    let lines = 1;
    let used = 0;
    for (const word of value.split(/\s+/)) {
        if (!word) continue;
        let remaining = word.length;
        if (used && used + 1 + remaining > capacity) {
            lines++;
            used = 0;
        }
        while (remaining > capacity) {
            lines++;
            remaining -= capacity;
        }
        used = remaining + (used ? used + 1 : 0);
    }
    const height = Math.max(video ? 185 : kind === "root" ? 100 : kind === "branch" ? 86 : 72,
        Math.ceil(28 + lines * fontSize * 1.35 + 14));
    return { id: randomUUID(), type: "text", x: 0, y: 0, width, height,
        rotation: 0, text: value, fontSize, fontFamily: "Arial",
        fontWeight: kind === "topic" ? 500 : 700, fill: "#1E3A5F",
        background: fill, stroke, strokeWidth: kind === "root" ? 3 : kind === "branch" ? 2.5 : 2 };
}

function mindmapTextFits(node: CanvasText): boolean {
    if (getYoutubeVideo(node.text)) return true;
    const visibleText = withoutYoutubeVideos(node.text);
    const capacity = Math.max(1, Math.floor((node.width - 28) / (node.fontSize * 0.75)));
    let lines = 1;
    let used = 0;
    for (const word of visibleText.split(/\s+/)) {
        if (!word) continue;
        let remaining = word.length;
        if (used && used + 1 + remaining > capacity) {
            lines++;
            used = 0;
        }
        while (remaining > capacity) {
            lines++;
            remaining -= capacity;
        }
        used = remaining + (used ? used + 1 : 0);
    }
    return 28 + lines * node.fontSize * 1.35 <= node.height;
}

function buildMindmap(input: Record<string, unknown>, viewport: AiViewport,
    occupied: LayoutBox[]): PresetResult {
    const center = label(input.center, "mind map center", 80);
    if (!Array.isArray(input.branches) || input.branches.length < 2 ||
        input.branches.length > MAX_MINDMAP_BRANCHES) {
        invalid(`mind map branches; use two to ${MAX_MINDMAP_BRANCHES} branches`);
    }
    const branches = input.branches.map((value, index) => {
        const branch = record(value, `mind map branch ${index + 1}`);
        const name = label(branch.label, "mind map branch label", 80);
        if (!Array.isArray(branch.topics) || branch.topics.length < 1 ||
            branch.topics.length > MAX_MINDMAP_TOPICS_PER_BRANCH) {
            invalid(`mind map topics; use one to ${MAX_MINDMAP_TOPICS_PER_BRANCH} per branch`);
        }
        const topics = branch.topics.map((topic, topicIndex) =>
            label(topic, `mind map topic ${topicIndex + 1}`, 160));
        if (new Set(topics.map(topic => topic.toLowerCase())).size !== topics.length) {
            invalid("duplicate mind map topic");
        }
        return { name, topics };
    });
    if (new Set(branches.map(branch => branch.name.toLowerCase())).size !== branches.length) {
        invalid("duplicate mind map branch");
    }

    const root = mindmapNode(center, "root", "#FFF8F1", "#1E3A5F");
    const nodes: CanvasText[] = [root];
    const groups: { branch: CanvasText; topics: CanvasText[]; color: string;
        side: "left" | "right"; height: number }[] = [];
    branches.forEach(({ name, topics }, index) => {
        const palette = MINDMAP_COLORS[index % MINDMAP_COLORS.length]!;
        const branch = mindmapNode(name, "branch", palette.fill, palette.line);
        nodes.push(branch);
        const topicNodes = topics.map(topic => {
            const child = mindmapNode(topic, "topic", palette.fill, palette.line);
            nodes.push(child);
            return child;
        });
        const stackHeight = topicNodes.reduce((sum, node) => sum + node.height, 0) +
            Math.max(0, topicNodes.length - 1) * 18;
        groups.push({ branch, topics: topicNodes, color: palette.line,
            side: index % 2 === 0 ? "left" : "right",
            height: Math.max(branch.height, stackHeight) });
    });
    const leftGroups = groups.filter(group => group.side === "left");
    const rightGroups = groups.filter(group => group.side === "right");
    const sideHeight = (items: typeof groups) => items.reduce((sum, group) => sum + group.height, 0) +
        Math.max(0, items.length - 1) * 80;
    const totalHeight = Math.max(root.height, sideHeight(leftGroups), sideHeight(rightGroups));
    root.x = -root.width / 2;
    root.y = (totalHeight - root.height) / 2;
    const widestLeft = Math.max(...leftGroups.map(group => group.branch.width));
    const widestRight = Math.max(...rightGroups.map(group => group.branch.width));
    const leftTopicRight = root.x - 180 - widestLeft - 150;
    const rightTopicLeft = root.x + root.width + 180 + widestRight + 150;
    const placeSide = (items: typeof groups, side: "left" | "right") => {
        let y = (totalHeight - sideHeight(items)) / 2;
        for (const group of items) {
            group.branch.x = side === "left" ? root.x - 180 - group.branch.width
                : root.x + root.width + 180;
            group.branch.y = y + (group.height - group.branch.height) / 2;
            const stackHeight = group.topics.reduce((sum, node) => sum + node.height, 0) +
                Math.max(0, group.topics.length - 1) * 18;
            let topicY = y + (group.height - stackHeight) / 2;
            for (const child of group.topics) {
                child.x = side === "left" ? leftTopicRight - child.width : rightTopicLeft;
                child.y = topicY;
                topicY += child.height + 18;
            }
            y += group.height + 80;
        }
    };
    placeSide(leftGroups, "left");
    placeSide(rightGroups, "right");
    const fitted = fitGroup(nodes, viewport, occupied, "mind map");
    if (fitted.some(node => node.type !== "text" || !mindmapTextFits(node))) {
        invalid("mind map text; pan to a clearer area or request fewer topics");
    }
    const byId = new Map(fitted.map(object => [object.id, object]));
    const fittedRoot = byId.get(root.id);
    if (!fittedRoot || fittedRoot.type !== "text") invalid("mind map root placement");
    const lines: BoardObject[] = [];
    groups.forEach(group => {
        const main = byId.get(group.branch.id);
        if (!main || main.type !== "text") invalid("mind map branch placement");
        const left = group.side === "left";
        const points: { x: number; y: number }[] = [];
        const breaks: number[] = [];
        const addCurve = (start: { x: number; y: number }, end: { x: number; y: number }) => {
            if (points.length) breaks.push(points.length);
            points.push(...mindmapCurve(start, end));
        };
        const rootCenter = fittedRoot.y + fittedRoot.height / 2;
        const mainCenter = main.y + main.height / 2;
        const rootOffset = Math.max(-fittedRoot.height * 0.35,
            Math.min(fittedRoot.height * 0.35, (mainCenter - rootCenter) * 0.12));
        addCurve(
            { x: left ? fittedRoot.x : fittedRoot.x + fittedRoot.width,
                y: rootCenter + rootOffset },
            { x: left ? main.x + main.width : main.x, y: mainCenter });
        group.topics.forEach((topic, index) => {
            const child = byId.get(topic.id);
            if (!child || child.type !== "text") invalid("mind map topic placement");
            addCurve(
                { x: left ? main.x : main.x + main.width,
                    y: main.y + main.height * ((index + 1) / (group.topics.length + 1)) },
                { x: left ? child.x + child.width : child.x,
                    y: child.y + child.height / 2 });
        });
        lines.push({ id: randomUUID(), type: "stroke", points, breaks,
            stroke: group.color, strokeWidth: 3 });
    });
    return { commands: commands([...lines, ...fitted]), primary: fittedRoot, refs: new Map() };
}

export function buildPreset(type: PresetType, value: unknown, viewport: AiViewport,
    occupied: LayoutBox[]): PresetResult {
    const input = record(value, `${type} preset`);
    if (input.action !== "create") invalid(`${type} action`);
    const result = type === "table" ? buildTable(input, viewport, occupied)
        : type === "timeline" ? buildTimeline(input, viewport, occupied)
        : type === "route" ? buildRoute(input, viewport, occupied)
        : type === "tree" ? buildTree(input, viewport, occupied)
        : type === "hierarchy" ? buildHierarchyPreset(input, viewport, occupied)
        : type === "binaryTree" ? buildBinaryTreePreset(input, viewport, occupied)
        : type === "graph" ? buildGraphPreset(input, viewport, occupied)
        : type === "familyTree" ? input.unions !== undefined || input.parentChild !== undefined
        ? buildExtendedFamilyTreePreset(input, viewport, occupied)
        : buildFamilyTreePreset(input, viewport, occupied)
        : buildMindmap(input, viewport, occupied);

    const created = result.commands.flatMap(command => command.type === "createBoardObject"
        ? [command.boardObject] : []);
    const embeddedLinks = created.flatMap(object => object.type === "text" || object.type === "textbox"
        ? getYoutubeVideo(object.text) ? [] : findYoutubeVideos(object.text) : []);
    if (embeddedLinks.length === 0) return result;
    if (result.commands.length + embeddedLinks.length > 300) {
        invalid("preset size with video thumbnails; use fewer links");
    }
    const boxes = created.map(visualBox).filter((box): box is LayoutBox => box !== null);
    const right = Math.max(viewport.x, ...boxes.map(box => box.x + box.width));
    const top = boxes.length ? Math.min(...boxes.map(box => box.y)) : viewport.y;
    for (const object of created) {
        if (object.type === "text" || object.type === "textbox") {
            if (!getYoutubeVideo(object.text)) object.text = withoutYoutubeVideos(object.text);
        }
    }
    const previews = embeddedLinks.map((video, index) => canvasText(video.url,
        right + 24 + (index % 3) * 240, top + Math.floor(index / 3) * 148,
        220, 124, 14));
    const previewBoxes = previews.map(visualBox).filter((box): box is LayoutBox => box !== null);
    if (previewBoxes.length) occupied.push({ x: Math.min(...previewBoxes.map(box => box.x)),
        y: Math.min(...previewBoxes.map(box => box.y)),
        width: Math.max(...previewBoxes.map(box => box.x + box.width)) - Math.min(...previewBoxes.map(box => box.x)),
        height: Math.max(...previewBoxes.map(box => box.y + box.height)) - Math.min(...previewBoxes.map(box => box.y)) });
    return { ...result, commands: [...result.commands, ...commands(previews)] };
}
