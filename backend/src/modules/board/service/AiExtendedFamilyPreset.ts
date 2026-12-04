import { randomUUID } from "crypto";
import type { BoardObject, CanvasText, EditorCommand, Stroke } from "@whiteboard/common";
import { appError, AppErrorCode } from "../../../lib/errors/app.exception";
import { fitIllustration, type LayoutBox } from "./AiLayout";
import type { AiViewport } from "./AiBoardService";
import type { PresetResult } from "./AiPresets";

type Person = { ref: string; name: string; birthYear: number; deathYear?: number;
    generation: number; object: CanvasText };
type Union = { partners: [Person, Person]; status: "married" | "divorced" | "widowed";
    startYear: number; endYear?: number };
type ParentLink = { parent: Person; child: Person; kind: "biological" | "adopted" | "step" };
type Point = { x: number; y: number };
type Pattern = "solid" | "dashed" | "dotted";
const MAX_PEOPLE = 80;
const MAX_UNIONS = 40;
const MAX_PARENT_LINKS = 150;
const COLORS = { marriage: "#F97316", divorce: "#C2410C", biological: "#1E3A5F",
    adopted: "#0F766E", step: "#7C3AED", widowed: "#64748B" } as const;

function invalid(reason: string): never {
    throw appError(AppErrorCode.INVALID_INPUT, { details: `AI proposed an invalid extended family tree: ${reason}` });
}

function record(value: unknown, name: string): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) invalid(name);
    return value as Record<string, unknown>;
}

function word(value: unknown, name: string, max = 80): string {
    if (typeof value !== "string" || !value.trim() || value.length > max || /[\r\n\t]/.test(value)) invalid(name);
    return value.trim();
}

function year(value: unknown, name: string): number {
    const now = new Date().getFullYear();
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1700 || value > now) invalid(name);
    return value;
}

function personNode(person: Pick<Person, "name" | "birthYear" | "deathYear" | "generation">,
    showDates: boolean): CanvasText {
    const dates = `${person.birthYear}–${person.deathYear ?? ""}`;
    const palette = ["#FFF1E6", "#EEF4FA", "#E7F5F1", "#F1ECFF", "#FCEAF2", "#FFF5D9"];
    return { id: randomUUID(), type: "text", x: 0, y: 0, width: 220, height: showDates ? 94 : 70,
        rotation: 0, text: showDates ? `${person.name}\n${dates}` : person.name, fontSize: 16,
        fontFamily: "Arial", fontWeight: 600, fill: "#1E3A5F",
        background: palette[(person.generation - 1) % palette.length]!,
        stroke: person.generation === 1 ? "#F97316" : "#1E3A5F", strokeWidth: 2 };
}

function styledStroke(segments: [Point, Point][], stroke: string, pattern: Pattern,
    strokeWidth = 3): Stroke {
    const points: Point[] = [];
    const breaks: number[] = [];
    const add = (a: Point, b: Point) => {
        if (points.length) breaks.push(points.length);
        points.push(a, b);
    };
    for (const [a, b] of segments) {
        if (pattern === "solid") { add(a, b); continue; }
        const distance = Math.hypot(b.x - a.x, b.y - a.y);
        if (distance < 1) continue;
        const dash = Math.max(pattern === "dotted" ? 5 : 15, distance / 90);
        const gap = pattern === "dotted" ? dash * 1.5 : dash * 0.7;
        for (let offset = 0; offset < distance; offset += dash + gap) {
            const end = Math.min(distance, offset + dash);
            const at = (value: number): Point => ({ x: a.x + (b.x - a.x) * value / distance,
                y: a.y + (b.y - a.y) * value / distance });
            add(at(offset), at(end));
        }
    }
    if (points.length < 2) invalid("relationship geometry");
    return { id: randomUUID(), type: "stroke", points, breaks, stroke, strokeWidth };
}

export function buildExtendedFamilyTreePreset(input: Record<string, unknown>, viewport: AiViewport,
    occupied: LayoutBox[]): PresetResult {
    for (const option of ["showDates", "showGenerationLabels", "showLegend"] as const) {
        if (input[option] !== undefined && typeof input[option] !== "boolean") invalid(option);
    }
    const showDates = input.showDates !== false;
    if (!Array.isArray(input.people) || input.people.length < 3 || input.people.length > MAX_PEOPLE) {
        invalid(`people; use 3–${MAX_PEOPLE}`);
    }
    if (!Array.isArray(input.unions) || input.unions.length < 1 || input.unions.length > MAX_UNIONS ||
        !Array.isArray(input.parentChild) || input.parentChild.length < 2 ||
        input.parentChild.length > MAX_PARENT_LINKS) {
        invalid("unions or parent-child links");
    }
    const rawPeople = input.people.map((value, index) => record(value, `person ${index + 1}`));
    const zeroBased = rawPeople.some(person => person.generation === 0);
    const people: Person[] = rawPeople.map((value, index) => {
        const ref = word(value.ref, `person ${index + 1} reference`, 50);
        const name = word(value.name, `person ${index + 1} name`);
        const birthYear = year(value.birthYear, `person ${index + 1} birth year`);
        const deathYear = value.deathYear === undefined
            ? birthYear < new Date().getFullYear() - 115 ? birthYear + 85 : undefined
            : year(value.deathYear, `person ${index + 1} death year`);
        if (deathYear !== undefined && deathYear < birthYear) invalid("death before birth");
        const generation = typeof value.generation === "number" && Number.isInteger(value.generation)
            ? value.generation + (zeroBased ? 1 : 0) : NaN;
        if (!Number.isInteger(generation) || generation < 1 || generation > 8) invalid("generation");
        const person = { ref, name, birthYear, ...(deathYear === undefined ? {} : { deathYear }), generation };
        return { ...person, object: personNode(person, showDates) };
    });
    const byRef = new Map(people.map(person => [person.ref, person]));
    if (byRef.size !== people.length ||
        new Set(people.map(person => person.name.toLowerCase())).size !== people.length) {
        invalid("duplicate person name or reference");
    }
    const generations = Math.max(...people.map(person => person.generation));
    if (generations < 3 || Array.from({ length: generations }, (_, index) => index + 1)
        .some(generation => !people.some(person => person.generation === generation))) {
        invalid("missing generation");
    }
    const unions: Union[] = input.unions.map((raw, index) => {
        const value = record(raw, `union ${index + 1}`);
        if (!Array.isArray(value.partners) || value.partners.length !== 2) invalid("union partners");
        const partners = value.partners.map(ref => byRef.get(word(ref, "union partner reference", 50)));
        if (!partners[0] || !partners[1] || partners[0] === partners[1] ||
            partners[0].generation !== partners[1].generation) invalid("union partner references");
        const rawStatus = value.status;
        if (rawStatus !== "married" && rawStatus !== "divorced" && rawStatus !== "widowed") invalid("union status");
        let status: Union["status"] = rawStatus;
        const adultYear = Math.max(partners[0].birthYear, partners[1].birthYear) + 16;
        const firstDeath = Math.min(...partners.map(person => person!.deathYear ?? Infinity));
        const proposedStart = value.startYear === undefined ? adultYear + 4
            : year(value.startYear, "union start year");
        // Union dates are layout metadata, so repair a premature model date instead of
        // rejecting an otherwise coherent tree. Birth and parent-child dates remain strict.
        const startYear = Math.max(adultYear, proposedStart > firstDeath ? adultYear : proposedStart);
        if (startYear > firstDeath) invalid("union chronology");
        if (status === "married" && firstDeath < Infinity) status = "widowed";
        const endYear = status === "widowed" ? firstDeath
            : value.endYear === undefined ? undefined : year(value.endYear, "union end year");
        if (status === "widowed" && !Number.isFinite(endYear) ||
            endYear !== undefined && endYear < startYear ||
            status === "divorced" && (endYear === undefined || endYear > firstDeath)) {
            invalid("union chronology");
        }
        return { partners: partners as [Person, Person], status, startYear,
            ...(endYear === undefined ? {} : { endYear }) };
    });
    if (!unions.some(union => union.partners[0].generation === 1)) invalid("founding couple");
    if (new Set(unions.map(union => union.partners.map(person => person.ref).sort().join("|")))
        .size !== unions.length) invalid("duplicate union");
    const parentChild: ParentLink[] = input.parentChild.map((raw, index) => {
        const value = record(raw, `parent-child link ${index + 1}`);
        const parent = byRef.get(word(value.parent, "parent reference", 50));
        const child = byRef.get(word(value.child, "child reference", 50));
        const kind = value.kind;
        if (!parent || !child || parent.generation + 1 !== child.generation ||
            kind !== "biological" && kind !== "adopted" && kind !== "step") {
            invalid("parent-child reference or kind");
        }
        const age = child.birthYear - parent.birthYear;
        if (age < (kind === "biological" ? 14 : 16) || age > 70 ||
            kind === "biological" && parent.deathYear !== undefined && child.birthYear > parent.deathYear + 1 ||
            kind !== "biological" && parent.deathYear !== undefined && child.birthYear > parent.deathYear) {
            invalid("parent-child chronology");
        }
        return { parent, child, kind };
    });
    if (new Set(parentChild.map(link => `${link.parent.ref}|${link.child.ref}`)).size !== parentChild.length) {
        invalid("duplicate parent-child relationship");
    }
    for (const child of people) {
        const biological = parentChild.filter(link => link.child === child && link.kind === "biological");
        if (biological.length > 2) invalid("more than two biological parents");
    }
    const neighbors = new Map(people.map(person => [person.ref, new Set<string>()]));
    const connect = (a: Person, b: Person) => { neighbors.get(a.ref)!.add(b.ref); neighbors.get(b.ref)!.add(a.ref); };
    unions.forEach(union => connect(...union.partners));
    parentChild.forEach(link => connect(link.parent, link.child));
    const reached = new Set([unions.find(union => union.partners[0].generation === 1)!.partners[0].ref]);
    const queue = [...reached];
    while (queue.length) for (const next of neighbors.get(queue.shift()!)!) {
        if (!reached.has(next)) { reached.add(next); queue.push(next); }
    }
    if (reached.size !== people.length) invalid("disconnected person");

    const rows = Array.from({ length: generations }, (_, index) =>
        people.filter(person => person.generation === index + 1));
    // Keep siblings near their parents and then bring partners together where possible.
    for (let generation = 1; generation < generations; generation++) {
        const previous = rows[generation - 1]!;
        const ranks = new Map(previous.map((person, index) => [person.ref, index]));
        const original = new Map(rows[generation]!.map((person, index) => [person.ref, index]));
        const score = (person: Person): number => {
            const parents = parentChild.filter(link => link.child === person && link.kind !== "step")
                .map(link => ranks.get(link.parent.ref)).filter((rank): rank is number => rank !== undefined);
            if (parents.length) return parents.reduce((sum, rank) => sum + rank, 0) / parents.length +
                original.get(person.ref)! * 0.01;
            const partner = unions.flatMap(union => union.partners.includes(person)
                ? union.partners.filter(other => other !== person) : [])
                .find(other => parentChild.some(link => link.child === other && ranks.has(link.parent.ref)));
            return partner ? score(partner) + 0.005 : 1000 + original.get(person.ref)!;
        };
        rows[generation]!.sort((a, b) => score(a) - score(b) || original.get(a.ref)! - original.get(b.ref)!);
    }
    const maxCount = Math.max(...rows.map(row => row.length));
    rows.forEach((row, generation) => row.forEach((person, index) => {
        person.object.x = (maxCount - row.length) * 135 + index * 270;
        person.object.y = generation * 310 + 85;
    }));
    const headings: CanvasText[] = input.showGenerationLabels === false ? [] : rows.map((_, index) => ({
        id: randomUUID(), type: "text", x: -210, y: index * 310 + 94,
        width: 185, height: 45, rotation: 0,
        text: index === 0 ? "Founders" : `Generation ${index + 1}`,
        fontSize: 18, fontFamily: "Arial", fontWeight: 700, fill: "#1E3A5F",
    }));
    const legend = (input.showLegend === false ? [] : ["Marriage", "Divorce", "Biological", "Adoption", "Step"])
        .map((name, index): CanvasText => ({ id: randomUUID(), type: "text",
            x: index * 220 + 45, y: generations * 310 + 85, width: 160, height: 45,
            rotation: 0, text: name, fontSize: 14, fontFamily: "Arial",
            fontWeight: 600, fill: "#1E3A5F" }));
    const fitted = fitIllustration([...headings, ...people.map(person => person.object), ...legend],
        viewport, occupied);
    if (!fitted || fitted.some(object => object.type !== "text" || object.fontSize < 11)) {
        invalid("placement; use a larger or clearer planning area");
    }
    const fittedText = fitted as CanvasText[];
    const byObjectId = new Map(fittedText.map(object => [object.id, object]));
    const placed = (person: Person) => byObjectId.get(person.object.id)!;
    const unionStrokes: Stroke[] = unions.map((union, index) => {
        const [a, b] = union.partners.map(placed) as [CanvasText, CanvasText];
        const [left, right] = a.x <= b.x ? [a, b] : [b, a];
        const direct = right.x - (left.x + left.width) < 100;
        const segments: [Point, Point][] = direct
            ? [[{ x: left.x + left.width, y: left.y + left.height / 2 },
                { x: right.x, y: right.y + right.height / 2 }]]
            : (() => {
                const top = Math.min(left.y, right.y) - 25 - index % 3 * 14;
                return [[{ x: left.x + left.width / 2, y: left.y }, { x: left.x + left.width / 2, y: top }],
                    [{ x: left.x + left.width / 2, y: top }, { x: right.x + right.width / 2, y: top }],
                    [{ x: right.x + right.width / 2, y: top }, { x: right.x + right.width / 2, y: right.y }]] as [Point, Point][];
            })();
        return styledStroke(segments, union.status === "divorced" ? COLORS.divorce
            : union.status === "widowed" ? COLORS.widowed : COLORS.marriage,
        union.status === "divorced" ? "dashed" : "solid");
    });
    const groups = new Map<string, { parents: Person[]; children: Person[]; kind: ParentLink["kind"] }>();
    for (const link of parentChild) {
        const siblings = parentChild.filter(other => other.child === link.child && other.kind === link.kind)
            .map(other => other.parent).sort((a, b) => a.ref.localeCompare(b.ref));
        const key = `${link.kind}:${siblings.map(person => person.ref).join(",")}`;
        const group = groups.get(key) ?? { parents: siblings, children: [], kind: link.kind };
        if (!group.children.includes(link.child)) group.children.push(link.child);
        groups.set(key, group);
    }
    type RoutedGroup = { group: { parents: Person[]; children: Person[]; kind: ParentLink["kind"] };
        index: number; generation: number; left: number; right: number; lane: number;
        sourceY: number; targetY: number; busY: number };
    const routed: RoutedGroup[] = [...groups.values()].map((group, index) => {
        const nodes = [...group.parents, ...group.children].map(placed);
        const centers = nodes.map(node => node.x + node.width / 2);
        return { group, index, generation: group.parents[0]!.generation,
            left: Math.min(...centers), right: Math.max(...centers), lane: -1,
            sourceY: Math.max(...group.parents.map(parent => {
                const node = placed(parent); return node.y + node.height;
            })), targetY: Math.min(...group.children.map(child => placed(child).y)), busY: 0 };
    });
    const lanes = new Map<number, { left: number; right: number }[][]>();
    for (const route of [...routed].sort((a, b) => a.generation - b.generation || a.left - b.left)) {
        const row = lanes.get(route.generation) ?? [];
        let lane = row.findIndex(intervals => intervals.every(interval =>
            route.right + 18 < interval.left || route.left - 18 > interval.right));
        if (lane < 0) { lane = row.length; row.push([]); }
        row[lane]!.push({ left: route.left, right: route.right });
        route.lane = lane;
        lanes.set(route.generation, row);
    }
    for (const route of routed) {
        const count = lanes.get(route.generation)!.length;
        const fraction = count === 1 ? 0.5 : 0.25 + 0.5 * route.lane / (count - 1);
        route.busY = route.sourceY + (route.targetY - route.sourceY) * fraction;
    }
    // At a crossing, leave a small gap in the vertical line so the other family's
    // horizontal sibling bar never appears to join it.
    const splitAtOtherBuses = (a: Point, b: Point, route: RoutedGroup): [Point, Point][] => {
        const low = Math.min(a.y, b.y);
        const high = Math.max(a.y, b.y);
        const cuts = routed.filter(other => other !== route && other.generation === route.generation &&
            a.x >= other.left - 1 && a.x <= other.right + 1 &&
            other.busY > low + 7 && other.busY < high - 7)
            .map(other => other.busY).sort((x, y) => x - y);
        const pieces: [Point, Point][] = [];
        let previous = low;
        for (const cut of cuts) {
            if (cut - 6 > previous) pieces.push([{ x: a.x, y: previous }, { x: a.x, y: cut - 6 }]);
            previous = Math.max(previous, cut + 6);
        }
        if (high > previous) pieces.push([{ x: a.x, y: previous }, { x: a.x, y: high }]);
        return pieces;
    };
    const parentStrokes: Stroke[] = routed.map(route => {
        const { group, busY } = route;
        const parents = group.parents.map(placed);
        const children = group.children.map(placed);
        const parentXs = parents.map(parent => parent.x + parent.width / 2);
        const childXs = children.map(child => child.x + child.width / 2);
        const vertical: [Point, Point][] = [
            ...parents.map((parent): [Point, Point] => [{ x: parent.x + parent.width / 2,
                y: parent.y + parent.height }, { x: parent.x + parent.width / 2, y: busY }]),
            ...children.map((child): [Point, Point] => [{ x: child.x + child.width / 2, y: busY },
                { x: child.x + child.width / 2, y: child.y }]),
        ];
        const segments: [Point, Point][] = ([
            ...vertical.flatMap(([a, b]) => splitAtOtherBuses(a, b, route)),
            [{ x: Math.min(...parentXs, ...childXs), y: busY },
                { x: Math.max(...parentXs, ...childXs), y: busY }],
        ] as [Point, Point][]).filter(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y) > 1);
        return styledStroke(segments, group.kind === "adopted" ? COLORS.adopted
            : group.kind === "step" ? COLORS.step : COLORS.biological,
        group.kind === "adopted" ? "dotted" : group.kind === "step" ? "dashed" : "solid");
    });
    const legendColors = [COLORS.marriage, COLORS.divorce, COLORS.biological, COLORS.adopted, COLORS.step];
    const legendPatterns: Pattern[] = ["solid", "dashed", "solid", "dotted", "dashed"];
    const legendStrokes = legend.map((item, index) => {
        const label = byObjectId.get(item.id)!;
        return styledStroke([[{ x: label.x - 42, y: label.y + 22 },
            { x: label.x - 5, y: label.y + 22 }]], legendColors[index]!, legendPatterns[index]!, 3);
    });
    const objects: BoardObject[] = [...unionStrokes, ...parentStrokes, ...legendStrokes, ...fittedText];
    if (objects.length > 300) invalid("too many board objects");
    return { commands: objects.map(boardObject => ({ type: "createBoardObject", boardObject }) as EditorCommand),
        primary: placed(people[0]!), refs: new Map(people.map(person => [person.ref, placed(person)])) };
}
