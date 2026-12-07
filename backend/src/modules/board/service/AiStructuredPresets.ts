import { randomUUID } from "crypto";
import { getYoutubeVideo, type BoardObject, type CanvasText, type EditorCommand, type Stroke } from "@whiteboard/common";
import { appError, AppErrorCode } from "../../../lib/errors/app.exception";
import { fitIllustration, visualBox, type LayoutBox } from "./AiLayout";
import type { AiViewport } from "./AiBoardService";
import type { PresetResult } from "./AiPresets";

type TreeNode = { label: string; children: TreeNode[]; width: number; height: number;
    span: number; x: number; y: number; object?: CanvasText };
type GraphNode = { ref: string; label: string; level: number; object: CanvasText };
const MAX_OBJECTS = 300;
const COLORS = ["#F97316", "#1E3A5F", "#0F766E", "#7C3AED", "#BE185D", "#0369A1"];

function invalid(reason: string): never {
    throw appError(AppErrorCode.INVALID_INPUT, { details: `AI proposed an invalid ${reason}` });
}

function record(value: unknown, name: string): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) invalid(name);
    return value as Record<string, unknown>;
}

function string(value: unknown, name: string, max = 80): string {
    if (typeof value !== "string" || !value.trim() || value.length > max || /[\r\n\t]/.test(value)) invalid(name);
    return value.trim();
}

function node(label: string, depth: number, stroke = COLORS[depth % COLORS.length]!): CanvasText {
    const video = getYoutubeVideo(label);
    const width = video ? 320 : Math.min(240, Math.max(112, Math.ceil(label.length * 9.5 + 32)));
    const lines = Math.max(1, Math.ceil(label.length / Math.max(8, Math.floor((width - 26) / 10))));
    const height = video ? 190 : Math.max(76, 46 + lines * 24);
    return { id: randomUUID(), type: "text", x: 0, y: 0, width, height,
        rotation: 0, text: label, fontSize: 16, fontFamily: "Arial",
        fontWeight: depth === 0 ? 700 : 500, fill: "#1E3A5F",
        background: depth === 0 ? "#FFF1E6" : "#FFF8F1", stroke, strokeWidth: depth === 0 ? 3 : 2 };
}

function fittedNodes(nodes: CanvasText[], viewport: AiViewport, occupied: LayoutBox[], name: string): CanvasText[] {
    const fitted = fitIllustration(nodes, viewport, occupied);
    if (!fitted || fitted.some(item => item.type !== "text")) {
        throw appError(AppErrorCode.INVALID_INPUT, {
            details: `Not enough free space for this ${name}. Move to a clearer area or request fewer nodes.`,
        });
    }
    const text = fitted as CanvasText[];
    if (text.some(item => item.fontSize < 11 || item.width < 80 || item.height < 50)) {
        throw appError(AppErrorCode.INVALID_INPUT, {
            details: `This ${name} needs a larger planning area to keep its labels readable.`,
        });
    }
    const boxes = text.map(visualBox).filter((box): box is LayoutBox => box !== null);
    if (boxes.length) {
        const x = Math.min(...boxes.map(box => box.x));
        const y = Math.min(...boxes.map(box => box.y));
        occupied.push({ x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x,
            height: Math.max(...boxes.map(box => box.y + box.height)) - y });
    }
    return text;
}

function commands(objects: BoardObject[]): EditorCommand[] {
    if (objects.length > MAX_OBJECTS) invalid("diagram size; use at most 300 board objects");
    return objects.map(boardObject => ({ type: "createBoardObject", boardObject }));
}

function treeInput(value: unknown): TreeNode {
    let count = 0;
    const parse = (raw: unknown, depth: number): TreeNode => {
        if (depth > 8 || ++count > 95) invalid("hierarchy size; use at most nine levels and 95 nodes");
        const input = record(raw, "hierarchy node");
        const label = string(input.label, "hierarchy label");
        const children = input.children === undefined ? [] : input.children;
        if (!Array.isArray(children) || children.length > 12) invalid("hierarchy children");
        return { label, children: children.map(child => parse(child, depth + 1)),
            width: 0, height: 0, span: 0, x: 0, y: 0 };
    };
    return parse(value, 0);
}

function numericTree(start: number, end: number): TreeNode {
    const children = start === end ? [] : (() => {
        const middle = start + Math.floor((end - start) / 2);
        return [numericTree(start, middle), numericTree(middle + 1, end)];
    })();
    return { label: start === end ? String(start) : `${start}–${end}`, children,
        width: 0, height: 0, span: 0, x: 0, y: 0 };
}

function line(from: CanvasText, to: CanvasText, color: string, direction: "top-down" | "left-right",
    arrow = false, bend = 0): Stroke {
    const dx = (to.x + to.width / 2) - (from.x + from.width / 2);
    const dy = (to.y + to.height / 2) - (from.y + from.height / 2);
    const vertical = direction === "top-down" ? Math.abs(dy) > 1 : Math.abs(dx) < 1;
    const start = vertical ? { x: from.x + from.width / 2,
        y: dy >= 0 ? from.y + from.height : from.y }
        : { x: dx >= 0 ? from.x + from.width : from.x, y: from.y + from.height / 2 };
    const end = vertical ? { x: to.x + to.width / 2,
        y: dy >= 0 ? to.y : to.y + to.height }
        : { x: dx >= 0 ? to.x : to.x + to.width, y: to.y + to.height / 2 };
    const midpoint = vertical ? { x: start.x + bend, y: (start.y + end.y) / 2 }
        : { x: (start.x + end.x) / 2, y: start.y + bend };
    const points = [start, midpoint, end];
    const breaks = arrow ? [3, 5] : undefined;
    if (arrow) {
        const headX = end.x - midpoint.x;
        const headY = end.y - midpoint.y;
        const length = Math.hypot(headX, headY) || 1;
        const ux = headX / length;
        const uy = headY / length;
        const head = 12;
        points.push({ x: end.x - ux * head - uy * head * 0.55,
            y: end.y - uy * head + ux * head * 0.55 }, end,
            { x: end.x - ux * head + uy * head * 0.55,
                y: end.y - uy * head - ux * head * 0.55 }, end);
    }
    return { id: randomUUID(), type: "stroke", points,
        ...(breaks ? { breaks } : {}), stroke: color, strokeWidth: 3 };
}

function buildVisualTree(root: TreeNode, viewport: AiViewport, occupied: LayoutBox[]): PresetResult {
    const nodes: TreeNode[] = [];
    const measure = (current: TreeNode, depth: number): number => {
        current.object = node(current.label, depth);
        current.width = current.object.width;
        current.height = current.object.height;
        nodes.push(current);
        if (!current.children.length) return current.span = current.width + 28;
        const childWidth = current.children.reduce((sum, child) => sum + measure(child, depth + 1), 0);
        return current.span = Math.max(current.width + 28, childWidth);
    };
    measure(root, 0);
    const rowHeights: number[] = [];
    const collectHeights = (current: TreeNode, depth: number) => {
        rowHeights[depth] = Math.max(rowHeights[depth] ?? 0, current.height);
        current.children.forEach(child => collectHeights(child, depth + 1));
    };
    collectHeights(root, 0);
    const rowY = rowHeights.map((_, depth) =>
        rowHeights.slice(0, depth).reduce((sum, height) => sum + height + 75, 0));
    const place = (current: TreeNode, left: number, depth: number) => {
        current.x = left + (current.span - current.width) / 2;
        current.y = rowY[depth]!;
        current.object!.x = current.x;
        current.object!.y = current.y;
        let childLeft = left + (current.span - current.children.reduce((sum, child) => sum + child.span, 0)) / 2;
        for (const child of current.children) {
            place(child, childLeft, depth + 1);
            childLeft += child.span;
        }
    };
    place(root, 0, 0);
    const fitted = fittedNodes(nodes.map(item => item.object!), viewport, occupied, "hierarchy");
    const byId = new Map(fitted.map(item => [item.id, item]));
    const links: Stroke[] = [];
    const connect = (current: TreeNode) => {
        current.children.forEach((child, index) => {
            links.push(line(byId.get(current.object!.id)!, byId.get(child.object!.id)!,
                COLORS[index % COLORS.length]!, "top-down"));
            connect(child);
        });
    };
    connect(root);
    return { commands: commands([...links, ...fitted]), primary: byId.get(root.object!.id)!, refs: new Map() };
}

export function buildHierarchyPreset(input: Record<string, unknown>, viewport: AiViewport,
    occupied: LayoutBox[]): PresetResult {
    return buildVisualTree(treeInput(input.root), viewport, occupied);
}

export function buildBinaryTreePreset(input: Record<string, unknown>, viewport: AiViewport,
    occupied: LayoutBox[]): PresetResult {
    const start = input.start;
    const end = input.end;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        typeof start !== "number" || typeof end !== "number" || end < start || end - start > 63) {
        invalid("binary tree range; use at most 64 consecutive integers");
    }
    return buildVisualTree(numericTree(start, end), viewport, occupied);
}

export function buildGraphPreset(input: Record<string, unknown>, viewport: AiViewport,
    occupied: LayoutBox[]): PresetResult {
    if (!Array.isArray(input.nodes) || input.nodes.length < 2 || input.nodes.length > 60) invalid("graph nodes");
    if (!Array.isArray(input.edges) || input.edges.length < 1 || input.edges.length > 70) invalid("graph edges");
    if (input.direction !== undefined && input.direction !== "left-right" && input.direction !== "top-down") {
        invalid("graph direction");
    }
    const direction = input.direction === "left-right" ? "left-right" : "top-down";
    const nodes: GraphNode[] = input.nodes.map((raw, index) => {
        const value = record(raw, `graph node ${index + 1}`);
        const ref = string(value.ref, "graph node reference", 50);
        const label = string(value.label, "graph node label");
        return { ref, label, level: 0, object: node(label, 1) };
    });
    const byRef = new Map(nodes.map(item => [item.ref, item]));
    if (byRef.size !== nodes.length) invalid("duplicate graph node reference");
    const edges = input.edges.map((raw, index) => {
        const value = record(raw, `graph edge ${index + 1}`);
        const from = byRef.get(string(value.from, "graph edge source", 50));
        const to = byRef.get(string(value.to, "graph edge target", 50));
        if (!from || !to || from === to) invalid("graph edge reference");
        const label = value.label === undefined ? "" : string(value.label, "graph edge label", 40);
        return { from, to, label };
    });
    if (new Set(edges.map(edge => `${edge.from.ref}\u0000${edge.to.ref}`)).size !== edges.length) {
        invalid("duplicate graph edge");
    }
    const indegree = new Map(nodes.map(item => [item.ref, 0]));
    edges.forEach(edge => indegree.set(edge.to.ref, indegree.get(edge.to.ref)! + 1));
    const queue = nodes.filter(item => indegree.get(item.ref) === 0);
    let visited = 0;
    while (queue.length) {
        const current = queue.shift()!;
        visited++;
        edges.filter(edge => edge.from === current).forEach(edge => {
            edge.to.level = Math.max(edge.to.level, current.level + 1);
            indegree.set(edge.to.ref, indegree.get(edge.to.ref)! - 1);
            if (indegree.get(edge.to.ref) === 0) queue.push(edge.to);
        });
    }
    if (visited !== nodes.length) {
        const columns = Math.ceil(Math.sqrt(nodes.length));
        nodes.forEach((item, index) => { item.level = Math.floor(index / columns); });
    }
    const groups = new Map<number, GraphNode[]>();
    nodes.forEach(item => groups.set(item.level, [...(groups.get(item.level) ?? []), item]));
    const maxCount = Math.max(...[...groups.values()].map(group => group.length));
    for (const [level, group] of groups) group.forEach((item, index) => {
        if (direction === "top-down") {
            item.object.x = index * 260 + (maxCount - group.length) * 130;
            item.object.y = level * 180;
        } else {
            item.object.x = level * 260;
            item.object.y = index * 180 + (maxCount - group.length) * 90;
        }
    });
    const fitted = fittedNodes(nodes.map(item => item.object), viewport, occupied, "graph");
    const fittedById = new Map(fitted.map(item => [item.id, item]));
    const links = edges.map(edge => {
        const reverse = edges.some(other => other.from === edge.to && other.to === edge.from);
        const bend = reverse ? edge.from.ref < edge.to.ref ? -48 : 48 : 0;
        return line(fittedById.get(edge.from.object.id)!, fittedById.get(edge.to.object.id)!,
            "#F97316", direction, true, bend);
    });
    const edgeLabels = edges.flatMap((edge, index) => {
        if (!edge.label) return [];
        const anchor = links[index]!.points[1]!;
        const width = Math.max(70, edge.label.length * 8 + 20);
        const caption: CanvasText = { id: randomUUID(), type: "text",
            x: anchor.x - width / 2, y: anchor.y - 22, width, height: 44,
            rotation: 0, text: edge.label, fontSize: 12, fontFamily: "Arial",
            fontWeight: 600, fill: "#1E3A5F", background: "#FFFFFF" };
        return [caption];
    });
    return { commands: commands([...links, ...edgeLabels, ...fitted]), primary: fitted[0]!,
        refs: new Map(nodes.map(item => [item.ref, fittedById.get(item.object.id)!])) };
}

type FamilyPerson = { ref: string; name: string; generation: number; object: CanvasText };
type FamilyGroup = { parents: FamilyPerson[]; children: FamilyPerson[] };

export function exampleThreeGenerationFamily(): Record<string, unknown> {
    const people = [
        ["paternal-grandfather", "Paternal grandfather", 1],
        ["paternal-grandmother", "Paternal grandmother", 1],
        ["maternal-grandfather", "Maternal grandfather", 1],
        ["maternal-grandmother", "Maternal grandmother", 1],
        ["aunt", "Aunt", 2], ["aunt-partner", "Aunt's partner", 2],
        ["father", "Father", 2], ["mother", "Mother", 2],
        ["uncle", "Uncle", 2], ["uncle-partner", "Uncle's partner", 2],
        ["cousin-a", "Paternal cousin", 3], ["child-a", "Child 1", 3],
        ["child-b", "Child 2", 3], ["cousin-b", "Maternal cousin", 3],
    ].map(([ref, name, generation]) => ({ ref, name, generation }));
    const families = [
        { parents: ["paternal-grandfather", "paternal-grandmother"], children: ["aunt", "father"] },
        { parents: ["maternal-grandfather", "maternal-grandmother"], children: ["mother", "uncle"] },
        { parents: ["aunt", "aunt-partner"], children: ["cousin-a"] },
        { parents: ["father", "mother"], children: ["child-a", "child-b"] },
        { parents: ["uncle", "uncle-partner"], children: ["cousin-b"] },
    ];
    return { action: "create", objectType: "familyTree", people, families };
}

export function buildFamilyTreePreset(input: Record<string, unknown>, viewport: AiViewport,
    occupied: LayoutBox[]): PresetResult {
    if (!Array.isArray(input.people) || input.people.length < 3 || input.people.length > 60) {
        invalid("family tree people; use three to sixty people");
    }
    if (!Array.isArray(input.families) || input.families.length < 2 || input.families.length > 40) {
        invalid("family tree relationships");
    }
    const rawPeople = input.people.map((raw, index) => record(raw, `family person ${index + 1}`));
    const zeroBased = rawPeople.some(person => person.generation === 0);
    const people: FamilyPerson[] = rawPeople.map((person, index) => {
        const ref = string(person.ref, `family person ${index + 1} reference`, 50);
        const name = string(person.name, `family person ${index + 1} name`, 80);
        const value = person.generation;
        const generation = typeof value === "number" && Number.isInteger(value)
            ? value + (zeroBased ? 1 : 0) : NaN;
        if (!Number.isInteger(generation) || generation < 1 || generation > 3) {
            invalid("family generation; use three generations");
        }
        return { ref, name, generation, object: node(name, generation - 1) };
    });
    const byRef = new Map(people.map(person => [person.ref, person]));
    if (byRef.size !== people.length || [1, 2, 3].some(generation =>
        !people.some(person => person.generation === generation))) {
        invalid("family tree generations or duplicate person reference");
    }
    const childOwners = new Set<string>();
    const families: FamilyGroup[] = input.families.map((raw, index) => {
        const family = record(raw, `family relationship ${index + 1}`);
        if (!Array.isArray(family.parents) || family.parents.length < 1 || family.parents.length > 2 ||
            !Array.isArray(family.children) || family.children.length > 12) {
            invalid("family parents or children");
        }
        const parents = family.parents.map(ref => byRef.get(string(ref, "family parent reference", 50)));
        const children = family.children.map(ref => byRef.get(string(ref, "family child reference", 50)));
        if (parents.some(person => !person) || children.some(person => !person) ||
            new Set(parents).size !== parents.length || new Set(children).size !== children.length ||
            parents.some(person => person!.generation !== parents[0]!.generation) ||
            children.some(person => person!.generation !== parents[0]!.generation + 1) ||
            (children.length === 0 && parents.length < 2)) {
            invalid("family relationship references or generations");
        }
        for (const child of children) {
            if (childOwners.has(child!.ref)) invalid("duplicate family child");
            childOwners.add(child!.ref);
        }
        return { parents: parents as FamilyPerson[], children: children as FamilyPerson[] };
    });
    if (![1, 2].every(generation => families.some(family =>
        family.parents[0]!.generation === generation && family.children.length > 0)) ||
        !families.some(family => family.parents.length === 2)) {
        invalid("family tree; include parents and children across all three generations");
    }
    const rows = [1, 2, 3].map(generation => people.filter(person => person.generation === generation));
    for (const row of rows) {
        for (const family of families.filter(group => group.parents.length === 2)) {
            const first = row.indexOf(family.parents[0]!);
            const second = row.indexOf(family.parents[1]!);
            if (first < 0 || second < 0 || Math.abs(first - second) === 1) continue;
            const partner = row.splice(second, 1)[0]!;
            row.splice(row.indexOf(family.parents[0]!) + 1, 0, partner);
        }
    }
    const maxCount = Math.max(...rows.map(row => row.length));
    rows.forEach((row, generationIndex) => row.forEach((person, index) => {
        const centerX = (maxCount - row.length) * 140 + index * 280 + 120;
        person.object.x = centerX - person.object.width / 2;
        person.object.y = generationIndex * 350 + 75;
    }));
    const headings = ["Grandparents", "Parents", "Children & cousins"].map((name, index): CanvasText => ({
        id: randomUUID(), type: "text", x: -220, y: index * 350 + 83,
        width: 200, height: 55, rotation: 0, text: name,
        fontSize: 20, fontFamily: "Arial", fontWeight: 700, fill: "#1E3A5F",
    }));
    const fitted = fittedNodes([...headings, ...people.map(person => person.object)],
        viewport, occupied, "family tree");
    const fittedById = new Map(fitted.map(item => [item.id, item]));
    const links: Stroke[] = families.map((family, index) => {
        const parents = family.parents.map(person => fittedById.get(person.object.id)!);
        const children = family.children.map(person => fittedById.get(person.object.id)!);
        const points: { x: number; y: number }[] = [];
        const breaks: number[] = [];
        const segment = (a: { x: number; y: number }, b: { x: number; y: number }) => {
            if (points.length) breaks.push(points.length);
            points.push(a, b);
        };
        const centers = parents.map(person => person.x + person.width / 2);
        const middleX = centers.reduce((sum, center) => sum + center, 0) / centers.length;
        const startY = parents.length === 2
            ? parents[0]!.y + parents[0]!.height / 2
            : parents[0]!.y + parents[0]!.height;
        if (parents.length === 2) {
            const [left, right] = [...parents].sort((a, b) => a.x - b.x);
            segment({ x: left!.x + left!.width, y: startY }, { x: right!.x, y: startY });
        }
        if (children.length) {
            const childCenters = children.map(child => child.x + child.width / 2);
            const childTop = Math.min(...children.map(child => child.y));
            const busY = startY + (childTop - startY) * 0.58;
            segment({ x: middleX, y: startY }, { x: middleX, y: busY });
            const left = Math.min(middleX, ...childCenters);
            const right = Math.max(middleX, ...childCenters);
            if (right > left) segment({ x: left, y: busY }, { x: right, y: busY });
            children.forEach(child => segment({ x: child.x + child.width / 2, y: busY },
                { x: child.x + child.width / 2, y: child.y }));
        }
        return { id: randomUUID(), type: "stroke", points, breaks,
            stroke: COLORS[index % COLORS.length]!, strokeWidth: 3 };
    });
    return { commands: commands([...links, ...fitted]), primary: fittedById.get(people[0]!.object.id)!,
        refs: new Map(people.map(person => [person.ref, fittedById.get(person.object.id)!])) };
}
