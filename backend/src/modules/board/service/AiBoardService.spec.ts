import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { AiBoardService } from "./AiBoardService";
import { exampleExtensiveFamily } from "./AiExtendedFamilyExample";
import { visualBox } from "./AiLayout";
import type { BoardObject } from "@whiteboard/common";

const viewport = { x: 0, y: 0, width: 800, height: 600 };
const rectangle: BoardObject = {
    id: "selected", type: "rectangle", x: 10, y: 20,
    width: 100, height: 80, rotation: 0,
    fill: "#ffffff", stroke: "#1E3A5F", strokeWidth: 2,
};

async function withModelOutput(output: unknown, run: () => Promise<void>,
    inspectRequest?: (request: Record<string, unknown>) => void) {
    const previousKey = process.env.GEMINI_API_KEY;
    const previousFetch = globalThis.fetch;
    process.env.GEMINI_API_KEY = "test-key";
    globalThis.fetch = async (_input, init) => {
        const request = JSON.parse(String(init?.body)) as Record<string, unknown>;
        assert.deepEqual(request.generationConfig, { responseMimeType: "application/json" });
        inspectRequest?.(request);
        const responseOutput = typeof output === "function" ? (output as () => unknown)() : output;
        return new Response(JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify(responseOutput) }] } }],
        }), { status: 200 });
    };
    try { await run(); }
    finally {
        globalThis.fetch = previousFetch;
        if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previousKey;
    }
}

test("AI repairs one semantically invalid proposal using validator feedback", async () => {
    let calls = 0;
    const prompts: string[] = [];
    await withModelOutput(() => ++calls === 1
        ? { operations: [{ action: "create", objectType: "rectangle", width: "wide" }] }
        : { operations: [{ action: "create", objectType: "rectangle", width: 120, height: 80 }] },
    async () => {
        const proposal = await new AiBoardService().propose("Draw a rectangle", [], viewport);
        assert.equal(calls, 2);
        assert.equal(proposal.commands.length, 1);
        assert.equal(proposal.commands[0]?.type, "createBoardObject");
        assert.match(prompts[1]!, /previous JSON proposal was rejected/);
        assert.match(prompts[1]!, /width/);
    }, request => {
        const contents = request.contents as { parts: { text: string }[] }[];
        prompts.push(contents[0]!.parts[0]!.text);
    });
});

test("AI stops after one failed repair attempt", async () => {
    let calls = 0;
    await withModelOutput(() => {
        calls++;
        return { operations: [{ action: "create", objectType: "rectangle", width: "wide" }] };
    }, async () => {
        await assert.rejects(new AiBoardService().propose("Draw a rectangle", [], viewport), /Invalid input/);
        assert.equal(calls, 2);
    });
});

test("AI creates without receiving board objects when selection is empty", async () => {
    await withModelOutput({ summary: "Add a heading", operations: [{
        action: "create", objectType: "text", text: "Plan", x: 50, y: 60,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Add a heading", [], viewport);
        assert.deepEqual(proposal.sourceObjects, []);
        assert.equal(proposal.commands.length, 1);
        assert.equal(proposal.commands[0]?.type, "createBoardObject");
        if (proposal.commands[0]?.type === "createBoardObject") {
            assert.equal(proposal.commands[0].boardObject.type, "text");
            assert.equal(proposal.commands[0].boardObject.id.length > 0, true);
        }
    });
});

test("table preset keeps a label and adds a video thumbnail for an embedded YouTube link", async () => {
    const url = "https://www.youtube.com/watch?v=oe2fTSL85jA";
    await withModelOutput({ operations: [{ action: "create", objectType: "table",
        columns: ["Topic", "Resource"], rows: [["Introduction", `Watch this ${url}`]] }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a table with a video", [],
            { x: 0, y: 0, width: 2400, height: 1200 });
        const texts = proposal.commands.flatMap(command => command.type === "createBoardObject" &&
            command.boardObject.type === "text" ? [command.boardObject.text] : []);
        assert.ok(texts.includes(url));
        assert.ok(texts.includes("Watch this"));
        assert.equal(texts.filter(value => value.includes(url)).length, 1);
    });
});

test("ASCII tree preset adds a video thumbnail beside an embedded YouTube link", async () => {
    const url = "https://www.youtube.com/watch?v=oe2fTSL85jA";
    await withModelOutput({ operations: [{ action: "create", objectType: "tree",
        root: { label: "Resources", children: [{ label: `Video: ${url}` }] } }] }, async () => {
        const proposal = await new AiBoardService().propose("Create an ASCII tree with this video", [],
            { x: 0, y: 0, width: 2400, height: 1200 });
        const texts = proposal.commands.flatMap(command => command.type === "createBoardObject" &&
            command.boardObject.type === "text" ? [command.boardObject.text] : []);
        assert.ok(texts.includes(url));
        assert.ok(texts.some(value => value.includes("Video:") && !value.includes(url)));
    });
});

test("route preset keeps a stop label and adds its embedded video", async () => {
    const url = "https://youtu.be/oe2fTSL85jA";
    await withModelOutput({ operations: [{ action: "create", objectType: "route",
        stops: [{ label: "Tallinn", detail: `Travel guide ${url}` }, { label: "Riga" }],
        legs: [{ mode: "Bus" }] }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a route with this video", [],
            { x: 0, y: 0, width: 2400, height: 1200 });
        const texts = proposal.commands.flatMap(command => command.type === "createBoardObject" &&
            command.boardObject.type === "text" ? [command.boardObject.text] : []);
        assert.ok(texts.includes("https://www.youtube.com/watch?v=oe2fTSL85jA"));
        assert.ok(texts.some(value => value.includes("Travel guide") && !value.includes(url)));
    });
});

test("mind map preset renders a link-only video topic as a thumbnail node", async () => {
    const url = "https://www.youtube.com/watch?v=oe2fTSL85jA";
    await withModelOutput({ operations: [{ action: "create", objectType: "mindmap",
        center: "Learning", branches: [
            { label: "Videos", topics: [url] },
            { label: "Reading", topics: ["Books"] },
        ] }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a mind map with this video", [],
            { x: 0, y: 0, width: 2400, height: 1200 });
        const videoNodes = proposal.commands.flatMap(command => command.type === "createBoardObject" &&
            command.boardObject.type === "text" && command.boardObject.text === url
            ? [command.boardObject] : []);
        assert.equal(videoNodes.length, 1);
        assert.ok(videoNodes[0]!.width >= 200);
        assert.ok(videoNodes[0]!.height >= 100);
    });
});

test("selected large mind map gains empty branches above and below its center", async () => {
    const root: BoardObject = { id: "root", type: "text", x: 1800, y: 1800,
        width: 300, height: 100, rotation: 0, text: "Technology Startup",
        fontSize: 25, fontFamily: "Arial", fontWeight: 700, fill: "#1E3A5F",
        background: "#FFF8F1", stroke: "#1E3A5F", strokeWidth: 3 };
    const labels: BoardObject[] = Array.from({ length: 56 }, (_, index) => ({
        ...root, id: `label-${index}`, x: index % 2 ? 3000 : 600,
        y: 100 + index * 64, width: 240, height: 70, text: `Topic ${index}`,
        fontSize: index < 8 ? 21 : 18, strokeWidth: 2,
    }));
    const connectors: BoardObject[] = Array.from({ length: 8 }, (_, index) => ({
        id: `line-${index}`, type: "stroke", stroke: "#F97316", strokeWidth: 3,
        points: [{ x: 1800, y: 1850 }, { x: 600, y: 200 + index * 100 }],
    }));
    const selected = [root, ...labels, ...connectors];
    assert.equal(selected.length, 65);
    const proposal = await new AiBoardService().propose(
        "Add 2 main branches that are empty, one vertically up other one vertically down from mid area.",
        selected, { x: 0, y: 0, width: 4000, height: 4000 }, selected);
    const created = proposal.commands.flatMap(command => command.type === "createBoardObject"
        ? [command.boardObject] : []);
    assert.equal(created.length, 4);
    const nodes = created.filter((object): object is Extract<BoardObject, { type: "text" }> =>
        object.type === "text");
    assert.equal(nodes.length, 2);
    assert.ok(nodes.every(node => node.text === "" && node.x + node.width / 2 === root.x + root.width / 2));
    assert.ok(nodes.some(node => node.y + node.height < root.y));
    assert.ok(nodes.some(node => node.y > root.y + root.height));
    assert.equal(created.filter(object => object.type === "stroke").length, 2);
    assert.equal(proposal.sourceObjects.length, 65);
});

test("large selected strokes are summarized before sending board context to the model", async () => {
    const stroke: BoardObject = { id: "long-stroke", type: "stroke", stroke: "#F97316",
        strokeWidth: 3, points: Array.from({ length: 3000 }, (_, index) =>
            ({ x: index, y: index % 20 })) };
    await withModelOutput({ summary: "Added a note", operations: [{
        action: "create", objectType: "text", text: "Note", x: 200, y: 200,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Add a note", [stroke],
            { x: 0, y: 0, width: 4000, height: 1000 }, [stroke]);
        assert.equal(proposal.commands.length, 1);
    }, request => {
        const prompt = String((request.contents as { parts: { text: string }[] }[])[0]?.parts[0]?.text);
        assert.match(prompt, /"bounds":\{"x":0,"y":0,"width":2999,"height":19\}/);
        assert.ok(!prompt.includes('"points"'));
    });
});

test("table preset expands a seven-day itinerary into aligned rows and a total", async () => {
    const columns = ["Day", "City", "Activities", "Transportation", "Estimated Cost"];
    const rows = Array.from({ length: 7 }, (_, index) => [
        String(index + 1), ["Tallinn", "Riga", "Warsaw", "Berlin"][Math.min(index, 3)]!,
        "Old Town and local sights", "Bus or train", "Approx. €100",
    ]);
    await withModelOutput({ summary: "Seven-day plan", operations: [{
        action: "create", objectType: "table", title: "Europe trip", columns, rows,
        footer: ["Total", "", "", "", "Approx. €700"],
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a seven-day travel plan in a table", [],
            { x: 0, y: 0, width: 2000, height: 1200 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(objects.filter(object => object.type === "rectangle").length, 9);
        assert.equal(objects.filter(object => object.type === "text").length, 46);
        assert.ok(objects.some(object => object.type === "text" && object.text === "Approx. €700"));
        const header = objects.filter((object): object is Extract<BoardObject, { type: "text" }> =>
            object.type === "text" && columns.includes(object.text));
        assert.equal(header.length, 5);
        assert.ok(header.every(object => object.y === header[0]?.y));
        assert.ok(header[0] && header[4] && header[0].x < header[4].x);
        for (const object of objects) {
            const box = visualBox(object)!;
            assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 2000 && box.y + box.height <= 1200);
        }
    });
});

test("timeline preset expands events into cards, nodes and one spine", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "timeline", title: "Trip days",
        items: [
            { when: "Day 1", label: "Tallinn", detail: "Explore the old town" },
            { when: "Day 2", label: "Riga", detail: "Take the bus" },
            { when: "Day 3", label: "Warsaw", detail: "Visit museums" },
        ],
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Make a trip timeline", [],
            { x: 0, y: 0, width: 2000, height: 1200 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(objects.filter(object => object.type === "rectangle").length, 3);
        assert.equal(objects.filter(object => object.type === "circle").length, 3);
        const spine = objects.find(object => object.type === "stroke");
        assert.ok(spine?.type === "stroke");
        assert.equal(spine.points.length, 3);
        assert.ok(spine.points[0]!.y < spine.points[2]!.y);
    });
});

test("route preset expands stops and legs into short editable strokes", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "route", title: "Baltic route",
        stops: ["Tallinn", "Riga", "Warsaw", "Berlin"].map(label => ({ label })),
        legs: [
            { mode: "Bus", duration: "Approx. 4 h" },
            { mode: "Bus", duration: "Approx. 9 h" },
            { mode: "Train", duration: "Approx. 6 h" },
        ],
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a route map", [],
            { x: 0, y: 0, width: 2000, height: 1200 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(objects.filter(object => object.type === "rectangle").length, 4);
        assert.equal(objects.filter(object => object.type === "stroke").length, 3);
        assert.equal(objects.filter(object => object.type === "arrow").length, 0);
        assert.ok(objects.some(object => object.type === "text" && object.text.includes("Approx. 4 h")));
    });
});

test("14-day Estonia route keeps one distinct place per day across rows", async () => {
    const places = ["Tallinn", "Tartu", "Pärnu", "Narva", "Haapsalu", "Viljandi",
        "Rakvere", "Kuressaare", "Valga", "Võru", "Paide", "Jõhvi", "Elva", "Kärdla"];
    const stops = places.map((place, index) => ({ label: `Day ${index + 1} — ${place}` }));
    const legs = Array.from({ length: 13 }, () => ({ mode: "Transit" }));
    await withModelOutput({ summary: "14 places in Estonia", operations: [{
        action: "create", objectType: "route", title: "14-day Estonia trip", stops, legs,
    }] }, async () => {
        const proposal = await new AiBoardService().propose(
            "Create a 14 day travel plan in Estonia, every day a new place", [],
            { x: 0, y: 0, width: 3200, height: 3500 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        const cards = objects.filter((object): object is Extract<BoardObject, { type: "rectangle" }> =>
            object.type === "rectangle");
        assert.equal(cards.length, 14);
        assert.equal(objects.filter(object => object.type === "stroke").length, 13);
        assert.ok(objects.some(object => object.type === "text" && object.text === "Day 14 — Kärdla"));
        assert.ok(cards[0]!.y < cards[5]!.y && cards[5]!.y === cards[9]!.y);
        const legLabels = objects.filter((object): object is Extract<BoardObject, { type: "text" }> =>
            object.type === "text" && object.text === "Transit");
        assert.equal(legLabels.length, 13);
        for (let first = 0; first < cards.length; first++) {
            const a = visualBox(cards[first]!)!;
            assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= 3200 && a.y + a.height <= 3500);
            for (const label of legLabels) {
                const b = visualBox(label)!;
                assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x ||
                    a.y + a.height <= b.y || b.y + b.height <= a.y);
            }
            for (let second = first + 1; second < cards.length; second++) {
                const b = visualBox(cards[second]!)!;
                assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x ||
                    a.y + a.height <= b.y || b.y + b.height <= a.y);
            }
        }
    });
});

test("14-day route rejects missing or repeated places", async () => {
    const instruction = "Create a 14 day travel plan in Estonia, every day a new place";
    for (const labels of [
        Array.from({ length: 13 }, (_, index) => `Day ${index + 1} — Place ${index + 1}`),
        Array.from({ length: 14 }, (_, index) =>
            `Day ${index + 1} — Place ${index === 13 ? 1 : index + 1}`),
    ]) {
        await withModelOutput({ operations: [{ action: "create", objectType: "route",
            stops: labels.map(label => ({ label })),
            legs: Array.from({ length: labels.length - 1 }, () => ({ mode: "Transit" })),
        }] }, async () => {
            await assert.rejects(new AiBoardService().propose(instruction, [],
                { x: 0, y: 0, width: 3200, height: 3500 }), /Invalid input/);
        });
    }
});

test("long table and timeline presets retain all 14 days", async () => {
    const rows = Array.from({ length: 14 }, (_, index) =>
        [`Day ${index + 1}`, `Place ${index + 1}`, "Explore", "Transit", "Approx. €80"]);
    await withModelOutput({ operations: [{ action: "create", objectType: "table",
        title: "Estonia", columns: ["Day", "Place", "Activity", "Transport", "Cost"], rows,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a 14 day trip table", [],
            { x: 0, y: 0, width: 3200, height: 3500 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(objects.filter(object => object.type === "rectangle").length, 15);
        assert.ok(objects.some(object => object.type === "text" && object.text === "Day 14"));
    });
    await withModelOutput({ operations: [{ action: "create", objectType: "timeline",
        title: "Estonia", items: Array.from({ length: 14 }, (_, index) =>
            ({ when: `Day ${index + 1}`, label: `Place ${index + 1}`, detail: "Explore" })),
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a 14 day trip timeline", [],
            { x: 0, y: 0, width: 3200, height: 3500 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(objects.filter(object => object.type === "rectangle").length, 14);
        assert.ok(objects.some(object => object.type === "text" && object.text.includes("Day 14")));
    });
});

test("route, table and timeline presets support 30 entries", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "route",
        stops: Array.from({ length: 30 }, (_, index) => ({ label: `Stop ${index + 1}` })),
        legs: Array.from({ length: 29 }, () => ({ mode: "Transit" })),
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a 30 day trip route", [],
            { x: 0, y: 0, width: 4500, height: 7000 });
        assert.equal(proposal.commands.filter(command => command.type === "createBoardObject" &&
            command.boardObject.type === "rectangle").length, 30);
    });
    await withModelOutput({ operations: [{ action: "create", objectType: "table",
        title: "Thirty days", columns: Array.from({ length: 8 }, (_, index) => `Column ${index + 1}`),
        rows: Array.from({ length: 30 }, (_, index) =>
            Array.from({ length: 8 }, (_, column) => `${index + 1}-${column + 1}`)),
        footer: Array.from({ length: 8 }, () => "Total"),
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a 30 row table", [],
            { x: 0, y: 0, width: 4500, height: 7000 });
        assert.equal(proposal.commands.length, 289);
    });
    await withModelOutput({ operations: [{ action: "create", objectType: "timeline",
        items: Array.from({ length: 30 }, (_, index) =>
            ({ when: `Day ${index + 1}`, label: `Place ${index + 1}` })),
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a 30 day timeline", [],
            { x: 0, y: 0, width: 4500, height: 7000 });
        assert.equal(proposal.commands.filter(command => command.type === "createBoardObject" &&
            command.boardObject.type === "rectangle").length, 30);
    });
});

test("table preset rejects malformed rows before returning commands", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "table",
        columns: ["Day", "City"], rows: [["1"]],
    }] }, async () => {
        await assert.rejects(new AiBoardService().propose("Create a table", [], viewport), /Invalid input/);
    });
});

test("route preset rejects a missing leg instead of drawing a partial route", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "route",
        stops: [{ label: "Tallinn" }, { label: "Riga" }, { label: "Warsaw" }],
        legs: [{ mode: "Bus" }],
    }] }, async () => {
        await assert.rejects(new AiBoardService().propose("Create a route map", [], viewport), /Invalid input/);
    });
});

test("table preset rejects content that would overflow a cell", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "table",
        columns: ["Day", "Details"], rows: [["1", "W".repeat(180)]],
    }] }, async () => {
        await assert.rejects(new AiBoardService().propose("Create a table", [],
            { x: 0, y: 0, width: 2000, height: 1200 }), /Invalid input/);
    });
});

test("tree preset renders the portfolio hierarchy as one styled text object", async () => {
    const branchNames = ["Planning", "Design", "Development", "Deployment"];
    const root = { label: "Build Portfolio Website", children: branchNames.map(branch => ({
        label: branch,
        children: [1, 2, 3].map(task => ({ label: `${branch} task ${task}`,
            children: [1, 2].map(step => ({ label: `Complete step ${step}` })) })),
    })) };
    await withModelOutput({ operations: [{ action: "create", objectType: "tree", root }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a hierarchical ASCII tree for a portfolio project", [],
            { x: 0, y: 0, width: 2000, height: 1200 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(objects.length, 1);
        const tree = objects[0];
        assert.ok(tree?.type === "text");
        const lines = tree.text.split("\n");
        assert.equal(lines.length, 41);
        assert.equal(lines[0], "Build Portfolio Website");
        assert.equal(lines[1], "├── Planning");
        assert.equal(lines[2], "│   ├── Planning task 1");
        assert.equal(lines[3], "│   │   ├── Complete step 1");
        assert.equal(lines.at(-1), "        └── Complete step 2");
        assert.equal(tree.fontFamily, "monospace");
        assert.equal(tree.textAlign, "left");
        assert.equal(tree.runs?.length, 41);
        assert.equal(tree.runs?.[1]?.fill, "#F97316");
    });
});

test("ASCII tree preset accepts a fifth level", async () => {
    const root = { label: "Root", children: [{ label: "Branch", children: [{
        label: "Task", children: [{ label: "Step", children: [{ label: "Too deep" }] }],
    }] }] };
    await withModelOutput({ operations: [{ action: "create", objectType: "tree", root }] }, async () => {
        const proposal = await new AiBoardService().propose("Create an ASCII tree", [],
            { x: 0, y: 0, width: 12000, height: 6000 });
        assert.equal(proposal.commands.length, 1);
        const tree = proposal.commands[0];
        assert.ok(tree?.type === "createBoardObject" && tree.boardObject.type === "text");
        assert.match(tree.boardObject.text, /Too deep/);
    });
});

test("ASCII tree preset keeps 200 nodes in one editable text object", async () => {
    let remainingLeaves = 43;
    const root = { label: "Root", children: Array.from({ length: 12 }, (_, branch) => ({
        label: `Branch ${branch + 1}`,
        children: Array.from({ length: 12 }, (_, topic) => ({
            label: `Topic ${branch + 1}-${topic + 1}`,
            ...(remainingLeaves-- > 0 ? { children: [{ label: "Detail" }] } : {}),
        })),
    })) };
    await withModelOutput({ operations: [{ action: "create", objectType: "tree", root }] }, async () => {
        const proposal = await new AiBoardService().propose("Create an ASCII tree with 200 nodes", [],
            { x: 0, y: 0, width: 12000, height: 6000 });
        const object = proposal.commands[0];
        assert.ok(object?.type === "createBoardObject" && object.boardObject.type === "text");
        assert.equal(object.boardObject.text.split("\n").length, 200);
    });
});

test("number guessing prompt builds every value from 1 to 31 as a visual binary tree", async () => {
    const instruction = "Create a complete binary decision tree for a number guessing game. " +
        "The game involves guessing a whole number between 1 and 31. " +
        "Start with the entire range of possible numbers at the root. " +
        "At every decision node, divide the remaining possible numbers into two groups as evenly as possible: " +
        "The left branch represents the lower half. The right branch represents the upper half. " +
        "Continue recursively until every possible number has its own individual leaf node. " +
        "Label each decision node with the range of numbers it represents, and label every leaf node with its final number. " +
        "The tree must be fully expanded, with no missing numbers, overlapping ranges, or skipped levels. " +
        "Arrange the tree hierarchically from top to bottom, keeping left and right branches visually distinct. " +
        "Do not simplify or truncate the tree.";
    const proposal = await new AiBoardService().propose(instruction, [],
        { x: 0, y: 0, width: 7000, height: 2500 });
    const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
        ? [command.boardObject] : []);
    const nodes = objects.filter((object): object is Extract<BoardObject, { type: "text" }> =>
        object.type === "text");
    const links = objects.filter((object): object is Extract<BoardObject, { type: "stroke" }> =>
        object.type === "stroke");
    assert.equal(nodes.length, 61);
    assert.equal(links.length, 60);
    assert.equal(nodes[0]?.text, "1–31");
    assert.deepEqual(nodes.map(node => node.text).filter(value => /^\d+$/.test(value))
        .map(Number).sort((a, b) => a - b), Array.from({ length: 31 }, (_, index) => index + 1));
    assert.ok(nodes.every(node => node.x >= 0 && node.y >= 0 &&
        node.x + node.width <= 7000 && node.y + node.height <= 2500));
    assert.ok(new Set(links.map(link => link.stroke)).size >= 2);
    assert.ok(nodes.find(node => node.text === "1–16")!.x < nodes.find(node => node.text === "17–31")!.x);
    assert.ok(nodes.filter(node => /^\d+$/.test(node.text)).every(node => node.y > nodes[0]!.y));
    for (let first = 0; first < nodes.length; first++) {
        const a = visualBox(nodes[first]!)!;
        for (let second = first + 1; second < nodes.length; second++) {
            const b = visualBox(nodes[second]!)!;
            assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x ||
                a.y + a.height <= b.y || b.y + b.height <= a.y,
            `Binary tree nodes ${first} and ${second} overlap`);
        }
    }
});

test("binary tree preset fits its supported 64-value range", async () => {
    const proposal = await new AiBoardService().propose(
        "Create a complete binary tree for whole numbers between 1 and 64", [],
        { x: 0, y: 0, width: 7000, height: 2500 });
    assert.equal(proposal.commands.length, 253);
});

test("visual hierarchy supports deeper editable trees", async () => {
    const root = { label: "Root", children: [{ label: "Branch", children: [{
        label: "Task", children: [{ label: "Step", children: [{ label: "Detail",
            children: [{ label: "Leaf" }] }] }],
    }] }] };
    await withModelOutput({ operations: [{ action: "create", objectType: "hierarchy", root }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a visual hierarchy", [],
            { x: 0, y: 0, width: 4500, height: 4000 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(objects.filter(object => object.type === "text").length, 6);
        assert.equal(objects.filter(object => object.type === "stroke").length, 5);
    });
});

test("a visual tree request uses positioned nodes even if the model names the ASCII preset", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "tree",
        root: { label: "Root", children: [{ label: "Child" }] },
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a visual tree", [],
            { x: 0, y: 0, width: 4500, height: 4000 });
        assert.equal(proposal.commands.length, 3);
    });
});

test("graph preset lays out named nodes with shared directed connections", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "graph",
        direction: "top-down",
        nodes: [{ ref: "a", label: "Start" }, { ref: "b", label: "Option A" },
            { ref: "c", label: "Option B" }, { ref: "d", label: "Finish" }],
        edges: [{ from: "a", to: "b", label: "Yes" }, { from: "a", to: "c" },
            { from: "b", to: "d" }, { from: "c", to: "d" }],
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a diagram with a split and merge", [],
            { x: 0, y: 0, width: 4500, height: 4000 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(objects.filter(object => object.type === "text").length, 5);
        assert.ok(objects.some(object => object.type === "text" && object.text === "Yes"));
        const links = objects.filter((object): object is Extract<BoardObject, { type: "stroke" }> =>
            object.type === "stroke");
        assert.equal(links.length, 4);
        assert.ok(links.every(link => link.breaks?.length === 2));
    });
});

test("graph preset can represent a feedback loop", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "graph",
        nodes: [{ ref: "a", label: "Draft" }, { ref: "b", label: "Review" }],
        edges: [{ from: "a", to: "b" }, { from: "b", to: "a", label: "Revise" }],
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a review cycle diagram", [],
            { x: 0, y: 0, width: 4500, height: 4000 });
        assert.equal(proposal.commands.length, 5);
        const links = proposal.commands.flatMap(command =>
            command.type === "createBoardObject" && command.boardObject.type === "stroke"
                ? [command.boardObject] : []);
        assert.equal(links.length, 2);
        assert.notEqual(links[0]!.points[1]!.y, links[1]!.points[1]!.y);
    });
});

test("unnamed three-generation family prompt builds a connected example", async () => {
    const proposal = await new AiBoardService().propose(
        "Create a family tree with three generations, showing parents, children, and relationships.",
        [], { x: 0, y: 0, width: 5000, height: 2600 });
    const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
        ? [command.boardObject] : []);
    const names = objects.filter((object): object is Extract<BoardObject, { type: "text" }> =>
        object.type === "text");
    const links = objects.filter((object): object is Extract<BoardObject, { type: "stroke" }> =>
        object.type === "stroke");
    assert.equal(names.length, 17);
    assert.equal(links.length, 5);
    assert.ok(names.some(node => node.text === "Grandparents"));
    assert.ok(names.some(node => node.text === "Children & cousins"));
    assert.ok(names.find(node => node.text === "Paternal grandfather")!.y <
        names.find(node => node.text === "Father")!.y);
    assert.ok(names.find(node => node.text === "Father")!.y <
        names.find(node => node.text === "Child 1")!.y);
    assert.ok(links.some(link => (link.breaks?.length ?? 0) >= 4));
    for (let first = 0; first < names.length; first++) {
        const a = visualBox(names[first]!)!;
        for (let second = first + 1; second < names.length; second++) {
            const b = visualBox(names[second]!)!;
            assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x ||
                a.y + a.height <= b.y || b.y + b.height <= a.y,
            `Family nodes ${first} and ${second} overlap`);
        }
    }
});

test("family tree preset accepts named people and validates parent-child references", async () => {
    const people = [
        { ref: "a", name: "Alex", generation: 1 },
        { ref: "b", name: "Blair", generation: 1 },
        { ref: "c", name: "Casey", generation: 2 },
        { ref: "d", name: "Drew", generation: 2 },
        { ref: "e", name: "Eli", generation: 3 },
        { ref: "f", name: "Fin", generation: 3 },
    ];
    const families = [
        { parents: ["a", "b"], children: ["c"] },
        { parents: ["c", "d"], children: ["e", "f"] },
    ];
    await withModelOutput({ operations: [{ action: "create", objectType: "familyTree",
        people, families,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a family tree for Alex and Blair", [],
            { x: 0, y: 0, width: 5000, height: 2600 });
        assert.equal(proposal.commands.length, 11);
    });
    await withModelOutput({ operations: [{ action: "create", objectType: "familyTree",
        people, families: [{ parents: ["a", "b"], children: ["missing"] }, families[1]],
    }] }, async () => {
        await assert.rejects(new AiBoardService().propose("Create a family tree for Alex and Blair", [],
            { x: 0, y: 0, width: 5000, height: 2600 }), /Invalid input/);
    });
    await withModelOutput({ operations: [{ action: "create", objectType: "familyTree",
        people: [{ ...people[0], generation: "first" }, ...people.slice(1)], families,
    }] }, async () => {
        await assert.rejects(new AiBoardService().propose("Create a family tree for Alex and Blair", [],
            { x: 0, y: 0, width: 5000, height: 2600 }), /Invalid input/);
    });
});

test("extensive fictional family expands to editable people and distinct relationships", async () => {
    const instruction = "Create an extensive, multi-generational family tree using entirely fictional people. " +
        "Start with an elderly founding couple and fully expand the family tree with marriages, divorces, " +
        "half-siblings, stepchildren, adoption and younger descendants.";
    const proposal = await new AiBoardService().propose(instruction, [],
        { x: 0, y: 0, width: 12_000, height: 6000 });
    const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
        ? [command.boardObject] : []);
    const text = objects.filter((object): object is Extract<BoardObject, { type: "text" }> =>
        object.type === "text");
    const people = text.filter(object => /\b\d{4}–(?:\d{4})?$/.test(object.text));
    const lines = objects.filter((object): object is Extract<BoardObject, { type: "stroke" }> =>
        object.type === "stroke");
    assert.ok(people.length >= 50);
    assert.equal(new Set(people.map(person => person.text)).size, people.length);
    assert.ok(new Set(people.map(person => Math.round(person.y))).size >= 5);
    assert.ok(lines.some(line => line.stroke === "#C2410C" && (line.breaks?.length ?? 0) > 0));
    assert.ok(lines.some(line => line.stroke === "#0F766E" && (line.breaks?.length ?? 0) > 0));
    assert.ok(lines.some(line => line.stroke === "#7C3AED" && (line.breaks?.length ?? 0) > 0));
    for (let first = 0; first < people.length; first++) {
        const a = visualBox(people[first]!)!;
        for (let second = first + 1; second < people.length; second++) {
            const b = visualBox(people[second]!)!;
            assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x ||
                a.y + a.height <= b.y || b.y + b.height <= a.y,
            `People ${people[first]!.text} and ${people[second]!.text} overlap`);
        }
    }
});

test("extensive family keeps separate sibling bars attached to each parent group", async () => {
    const example = exampleExtensiveFamily();
    const proposal = await new AiBoardService().propose(
        "Create an extensive fictional multi-generational family tree", [],
        { x: 0, y: 0, width: 12_000, height: 6000 });
    const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
        ? [command.boardObject] : []);
    const lines = objects.filter((object): object is Extract<BoardObject, { type: "stroke" }> =>
        object.type === "stroke");
    const texts = objects.filter((object): object is Extract<BoardObject, { type: "text" }> =>
        object.type === "text");
    const byName = new Map(texts.map(text => [text.text.split("\n")[0], text]));
    const byRef = new Map(example.people.map(person => [person.ref, person]));
    const groups = new Map<string, { parents: string[]; children: string[] }>();
    for (const link of example.parentChild) {
        const parents = example.parentChild.filter(other => other.child === link.child &&
            other.kind === link.kind).map(other => other.parent).sort();
        const key = `${link.kind}:${parents.join(",")}`;
        const group = groups.get(key) ?? { parents, children: [] };
        if (!group.children.includes(link.child)) group.children.push(link.child);
        groups.set(key, group);
    }
    const familyLines = lines.slice(example.unions.length, example.unions.length + groups.size);
    assert.equal(familyLines.length, groups.size);
    const bars: { y: number; left: number; right: number; index: number }[] = [];
    for (const [index, group] of [...groups.values()].entries()) {
        const line = familyLines[index]!;
        for (const ref of group.parents) {
            const parent = byName.get(byRef.get(ref)!.name)!;
            const x = parent.x + parent.width / 2;
            const y = parent.y + parent.height;
            assert.ok(line.points.some(point => Math.abs(point.x - x) < 0.01 &&
                Math.abs(point.y - y) < 0.01), `Missing line from ${parent.text}`);
        }
        for (let point = 0; point + 1 < line.points.length; point += 2) {
            const a = line.points[point]!;
            const b = line.points[point + 1]!;
            if (Math.abs(a.y - b.y) < 0.01 && Math.abs(a.x - b.x) > 1) {
                bars.push({ y: a.y, left: Math.min(a.x, b.x), right: Math.max(a.x, b.x), index });
            }
        }
    }
    for (let first = 0; first < bars.length; first++) {
        for (let second = first + 1; second < bars.length; second++) {
            const a = bars[first]!;
            const b = bars[second]!;
            if (a.index === b.index || Math.abs(a.y - b.y) > 0.01) continue;
            assert.ok(Math.max(a.left, b.left) >= Math.min(a.right, b.right) - 0.01,
                `Separate families share a horizontal line at y=${a.y}`);
        }
    }
});

test("one-child family request uses four named generations from Arthur Maxwell", async () => {
    const instruction = "create a family tree with 4 generation, each time pair has 1 child, " +
        "dont mention what level of a parent they are, just write full name, first name and family name. " +
        "Start with Arthur Maxwell born in 1892";
    const proposal = await new AiBoardService().propose(instruction, [],
        { x: 0, y: 0, width: 5000, height: 2600 });
    const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
        ? [command.boardObject] : []);
    const people = objects.filter((object): object is Extract<BoardObject, { type: "text" }> =>
        object.type === "text");
    const lines = objects.filter(object => object.type === "stroke");
    assert.equal(people.length, 7);
    assert.equal(lines.length, 6);
    assert.equal(people[0]!.text, "Arthur Maxwell");
    assert.ok(people.every(person => /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(person.text)));
    assert.equal(new Set(people.map(person => Math.round(person.y))).size, 4);
    assert.ok(people.every(person => !/generation|grand|parent/i.test(person.text)));
});

test("extended family repairs incidental union dates for an old founder", async () => {
    const people = [
        { ref: "a", name: "Arthur Maxwell", birthYear: 1892, generation: 1 },
        { ref: "b", name: "Eleanor Maxwell", birthYear: 1894, generation: 1 },
        { ref: "c", name: "Victor Maxwell", birthYear: 1920, generation: 2 },
        { ref: "d", name: "Clara Maxwell", birthYear: 1922, generation: 2 },
        { ref: "e", name: "Julian Maxwell", birthYear: 1950, generation: 3 },
        { ref: "f", name: "Mara Maxwell", birthYear: 1951, generation: 3 },
    ];
    const unions = [
        { partners: ["a", "b"], status: "married", startYear: 1905 },
        { partners: ["c", "d"], status: "married", startYear: 1942 },
        { partners: ["e", "f"], status: "married", startYear: 1975 },
    ];
    const parentChild = [
        { parent: "a", child: "c", kind: "biological" },
        { parent: "b", child: "c", kind: "biological" },
        { parent: "c", child: "e", kind: "biological" },
        { parent: "d", child: "e", kind: "biological" },
    ];
    await withModelOutput({ operations: [{ action: "create", objectType: "familyTree",
        people, unions, parentChild,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create the Maxwell family tree", [],
            { x: 0, y: 0, width: 5000, height: 2600 });
        const texts = proposal.commands.flatMap(command => command.type === "createBoardObject" &&
            command.boardObject.type === "text" ? [command.boardObject.text] : []);
        assert.ok(texts.some(text => text.startsWith("Arthur Maxwell\n1892–")));
    });
});

test("extended family rejects impossible ages and disconnected people", async () => {
    const base = {
        people: [
            { ref: "a", name: "Alex Reed", birthYear: 1950, generation: 1 },
            { ref: "b", name: "Blair Reed", birthYear: 1951, generation: 1 },
            { ref: "c", name: "Casey Reed", birthYear: 1975, generation: 2 },
            { ref: "d", name: "Drew Reed", birthYear: 1998, generation: 3 },
        ],
        unions: [{ partners: ["a", "b"], status: "married", startYear: 1970 }],
        parentChild: [{ parent: "a", child: "c", kind: "biological" },
            { parent: "c", child: "d", kind: "biological" }],
    };
    const check = async (data: object) => withModelOutput({ operations: [{
        action: "create", objectType: "familyTree", ...data,
    }] }, async () => {
        await assert.rejects(new AiBoardService().propose("Create the Reed family tree", [],
            { x: 0, y: 0, width: 5000, height: 2600 }), /Invalid input/);
    });
    await check({ ...base, people: base.people.map(person => person.ref === "c"
        ? { ...person, birthYear: 1960 } : person) });
    await check({ ...base, parentChild: base.parentChild.slice(0, 1) });
});

test("web development mind map keeps four colored branches around a central node", async () => {
    const instruction = "Create a mind map about learning web development. Put Web Development in the center, " +
        "with 4 main branches: Frontend, Backend, Databases, and DevOps. Each branch should have " +
        "3 subtopics. Use different colors for each branch and connect related nodes.";
    const branches = [
        { label: "Frontend", topics: ["HTML", "CSS", "JavaScript"] },
        { label: "Backend", topics: ["APIs", "Authentication", "Servers"] },
        { label: "Databases", topics: ["SQL", "Schema Design", "Queries"] },
        { label: "DevOps", topics: ["Git", "CI/CD", "Deployment"] },
    ];
    await withModelOutput({ summary: "Web development mind map", operations: [{
        action: "create", objectType: "mindmap", center: "Web Development", branches,
    }] }, async () => {
        const proposal = await new AiBoardService().propose(instruction, [],
            { x: 0, y: 0, width: 4200, height: 3600 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        const nodes = objects.filter((object): object is Extract<BoardObject, { type: "text" }> =>
            object.type === "text");
        const links = objects.filter((object): object is Extract<BoardObject, { type: "stroke" }> =>
            object.type === "stroke");
        assert.equal(nodes.length, 17);
        assert.equal(links.length, 4);
        assert.deepEqual(nodes.map(object => object.text), ["Web Development",
            ...branches.flatMap(branch => [branch.label, ...branch.topics])]);
        const root = nodes[0]!;
        assert.ok(root.x > nodes[1]!.x && root.x < nodes[5]!.x);
        assert.equal(new Set([nodes[1]!.stroke, nodes[5]!.stroke,
            nodes[9]!.stroke, nodes[13]!.stroke]).size, 4);
        for (const node of nodes) {
            const box = visualBox(node)!;
            assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 4200 && box.y + box.height <= 3600);
            assert.ok(node.background && node.stroke);
        }
        for (let first = 0; first < nodes.length; first++) {
            for (let second = first + 1; second < nodes.length; second++) {
                const a = visualBox(nodes[first]!)!;
                const b = visualBox(nodes[second]!)!;
                assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x ||
                    a.y + a.height <= b.y || b.y + b.height <= a.y,
                `Mind map nodes ${first} and ${second} overlap`);
            }
        }
        assert.ok(links.every(link => link.points.length === 44 && link.breaks?.length === 3));
        assert.ok(proposal.commands.slice(0, 4).every(command =>
            command.type === "createBoardObject" && command.boardObject.type === "stroke"));
    }, request => {
        assert.ok(JSON.stringify(request).includes("mindmap"));
    });
});

test("large mind map adapts node size and fits eight branches with six topics each", async () => {
    const branches = Array.from({ length: 8 }, (_, branchIndex) => ({
        label: `Branch ${branchIndex + 1}`,
        topics: ["Basics", "A much longer subtopic about practical application",
            "Tools", "Practice", "Examples", "Review"],
    }));
    await withModelOutput({ summary: "Large learning map", operations: [{
        action: "create", objectType: "mindmap", center: "Learning Web Development",
        branches,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a large mind map", [],
            { x: 0, y: 0, width: 4200, height: 3600 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        const nodes = objects.filter((object): object is Extract<BoardObject, { type: "text" }> =>
            object.type === "text");
        const links = objects.filter((object): object is Extract<BoardObject, { type: "stroke" }> =>
            object.type === "stroke");
        assert.equal(nodes.length, 57);
        assert.equal(links.length, 8);
        assert.equal(proposal.commands.length, 65);
        assert.equal(new Set(links.map(link => link.stroke)).size, 8);
        assert.ok(links.every(link => link.breaks?.length === 6 && link.points.length === 77));
        const short = nodes.find(node => node.text === "Basics")!;
        const long = nodes.find(node => node.text.startsWith("A much longer"))!;
        assert.ok(long.width > short.width);
        for (let first = 0; first < nodes.length; first++) {
            const a = visualBox(nodes[first]!)!;
            assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.width <= 4200 && a.y + a.height <= 3600);
            for (let second = first + 1; second < nodes.length; second++) {
                const b = visualBox(nodes[second]!)!;
                assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x ||
                    a.y + a.height <= b.y || b.y + b.height <= a.y,
                `Large mind map nodes ${first} and ${second} overlap`);
            }
        }
    });
});

test("detailed Solar System map keeps all eight planets and six facts per planet", async () => {
    const planets = ["Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune"];
    const categories = ["Composition", "Atmosphere", "Moons", "Temperature", "Orbit", "Notable features"];
    const branches = planets.map(planet => ({ label: planet,
        topics: categories.map(category => `${category}: a concise fact about ${planet}`) }));
    await withModelOutput({ summary: "Solar System with eight planets", operations: [{
        action: "create", objectType: "mindmap", center: "Solar System", branches,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a detailed mind map of the Solar System", [],
            { x: 0, y: 0, width: 6500, height: 16_000 });
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        const text = objects.filter((object): object is Extract<BoardObject, { type: "text" }> =>
            object.type === "text");
        assert.equal(text.length, 57);
        assert.equal(objects.filter(object => object.type === "stroke").length, 8);
        assert.deepEqual(text.map(node => node.text), ["Solar System",
            ...branches.flatMap(branch => [branch.label, ...branch.topics])]);
    });
});

test("mind map accepts more than eight main branches with informative topics", async () => {
    const branches = Array.from({ length: 10 }, (_, index) => ({
        label: `Branch ${index + 1}`,
        topics: Array.from({ length: 8 }, (_, topic) =>
            `Characteristic ${topic + 1}: useful detail for branch ${index + 1}`),
    }));
    await withModelOutput({ operations: [{ action: "create", objectType: "mindmap",
        center: "Larger Map", branches,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a detailed mind map", [],
            { x: 0, y: 0, width: 6500, height: 16_000 });
        assert.equal(proposal.commands.length, 101);
    });
});

test("mind map supports twenty branches with twelve topics each", async () => {
    const branches = Array.from({ length: 20 }, (_, branch) => ({
        label: `Branch ${branch + 1}`,
        topics: Array.from({ length: 12 }, (_, topic) => `Topic ${branch + 1}-${topic + 1}`),
    }));
    await withModelOutput({ operations: [{ action: "create", objectType: "mindmap",
        center: "Large map", branches,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a detailed mind map with 20 branches", [],
            { x: 0, y: 0, width: 8000, height: 26_000 });
        assert.equal(proposal.commands.length, 281);
    });
});

test("mind map preset rejects missing topics", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "mindmap",
        center: "Web Development", branches: [
            { label: "Frontend", topics: ["HTML"] },
            { label: "Backend", topics: [] },
        ],
    }] }, async () => {
        await assert.rejects(new AiBoardService().propose("Create a mind map", [],
            { x: 0, y: 0, width: 2000, height: 1200 }), /Invalid input/);
    });
});

test("AI asks for a selection when an edit refers to existing content", async () => {
    await assert.rejects(new AiBoardService().propose("Add circles behind travel duration", [], viewport),
        (error: Error & { details?: string }) => error.details?.includes("Select the objects") === true);
});

test("AI centers background circles on selected durations and places them behind text", async () => {
    const city: BoardObject = { id: "city", type: "text", x: 80, y: 80,
        width: 100, height: 40, rotation: 0, text: "Tallinn", fontSize: 20,
        fontFamily: "Arial", fontWeight: 400, fill: "#1E3A5F" };
    const duration: BoardObject = { ...city, id: "duration", x: 300, y: 220,
        width: 90, height: 38, text: "2 h 15 min" };
    const proposal = await new AiBoardService().propose("Add circles behind travel duration",
        [city, duration], viewport);
    assert.equal(proposal.commands.length, 1);
    const command = proposal.commands[0];
    assert.ok(command?.type === "createBoardObject" && command.boardObject.type === "circle");
    assert.equal(command.beforeObjectId, duration.id);
    assert.equal(command.boardObject.x, duration.x + duration.width / 2);
    assert.equal(command.boardObject.y, duration.y + duration.height / 2);
    assert.ok(command.boardObject.radius > duration.width / 2);
});

test("AI rejects a background anchor outside the selection", async () => {
    await withModelOutput({ summary: "Background", operations: [{
        action: "create", objectType: "circle", anchorId: "unselected", placement: "behind",
    }] }, async () => {
        await assert.rejects(new AiBoardService().propose("Put a shape behind this", [rectangle], viewport),
            /Invalid input/);
    });
});

test("AI fits cat parts as one illustration while preserving overlap", async () => {
    await withModelOutput({ summary: "Cat", layoutMode: "illustration", operations: [
        { action: "create", objectType: "circle", ref: "body", x: 300, y: 280, radius: 100 },
        { action: "create", objectType: "circle", ref: "head", x: 300, y: 160, radius: 65 },
        { action: "create", objectType: "triangle", ref: "ear", x: 255, y: 80, width: 40, height: 65 },
    ] }, async () => {
        const proposal = await new AiBoardService().propose("Create a cat", [], viewport);
        const parts = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(parts.length, 3);
        const [body, head, ear] = parts;
        assert.ok(body?.type === "circle" && head?.type === "circle" && ear?.type === "triangle");
        assert.ok(Math.abs(body.x - head.x) < 1);
        assert.ok(head.y < body.y);
        assert.ok(ear.y + ear.height > head.y - head.radius);
        for (const part of parts) {
            const box = visualBox(part)!;
            assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 800 && box.y + box.height <= 600);
        }
    });
});

test("AI fits an illustration beside existing board content", async () => {
    await withModelOutput({ summary: "Cat", layoutMode: "illustration", operations: [
        { action: "create", objectType: "circle", x: 300, y: 280, radius: 100 },
        { action: "create", objectType: "circle", x: 300, y: 160, radius: 65 },
        { action: "create", objectType: "triangle", x: 255, y: 80, width: 40, height: 65 },
    ] }, async () => {
        const blocker: BoardObject = { ...rectangle, id: "blocker", x: 350, y: 250,
            width: 100, height: 100 };
        const proposal = await new AiBoardService().propose("Create a cat", [], viewport, [blocker]);
        const parts = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(parts.length, 3);
        const blockerBox = visualBox(blocker)!;
        for (const part of parts) {
            const box = visualBox(part)!;
            assert.ok(box.x + box.width <= blockerBox.x || box.x >= blockerBox.x + blockerBox.width ||
                box.y + box.height <= blockerBox.y || box.y >= blockerBox.y + blockerBox.height);
            assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 800 && box.y + box.height <= 600);
        }
    });
});

test("AI cannot update an object outside the selection", async () => {
    await withModelOutput({ summary: "Move it", operations: [{
        action: "update", objectType: "rectangle", targetId: "another", x: 90,
    }] }, async () => {
        await assert.rejects(
            new AiBoardService().propose("Move it", [rectangle], viewport),
            /Invalid input/,
        );
    });
});

test("AI translates selected text in place", async () => {
    const note: BoardObject = { id: "note-1", type: "textbox", x: 30, y: 40,
        width: 250, height: 250, rotation: 0, text: "Hello world",
        fontSize: 24, fontFamily: "Arial", fontWeight: 500, fill: "#1E3A5F",
        background: "#FEF3C7" };
    await withModelOutput({ operations: [{ action: "update", objectType: "textbox",
        targetId: note.id, text: "Tere maailm" }] }, async () => {
        const proposal = await new AiBoardService().propose(
            "Translate the selected text into Estonian", [note], viewport);
        assert.deepEqual(proposal.commands, [{ type: "updateBoardObject",
            boardObjectId: note.id, updates: { text: "Tere maailm" } }]);
        assert.deepEqual(proposal.sourceObjects, [note]);
    }, request => {
        const prompt = String((request.contents as { parts: { text: string }[] }[])[0]?.parts[0]?.text);
        assert.match(prompt, /Do not create any board objects/);
        assert.match(prompt, /Hello world/);
    });
});

test("AI maps a create-style translation to the one selected text object", async () => {
    const note: BoardObject = { id: "text-1", type: "text", x: 30, y: 40,
        width: 250, height: 250, rotation: 0, text: "Hello world",
        fontSize: 24, fontFamily: "Arial", fontWeight: 500, fill: "#1E3A5F" };
    await withModelOutput({ operations: [{ action: "create", objectType: "text",
        text: "Tere maailm", x: 100, y: 10 }] }, async () => {
        const proposal = await new AiBoardService().propose(
            "Translate the selected text into Estonian", [note], viewport);
        assert.deepEqual(proposal.commands, [{ type: "updateBoardObject",
            boardObjectId: note.id, updates: { text: "Tere maailm" } }]);
    });
});

test("AI puts a YouTube video inside the selected text box instead of creating another object", async () => {
    const box: BoardObject = { id: "box-1", type: "textbox", x: 30, y: 40,
        width: 320, height: 180, rotation: 0, text: "Text",
        fontSize: 24, fontFamily: "Arial", fontWeight: 400, fill: "#1E3A5F",
        background: "#FEF3C7" };
    const url = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    await withModelOutput({ summary: "Added a standalone card next to the selected box", operations: [{
        action: "create", objectType: "text", text: `[${url}](${url})`, x: 450, y: 40,
    }] }, async () => {
        const proposal = await new AiBoardService().propose(
            "put a random youtube video inside this box", [box], viewport);
        assert.deepEqual(proposal.commands, [{ type: "updateBoardObject",
            boardObjectId: box.id, updates: { text: url } }]);
        assert.deepEqual(proposal.sourceObjects, [box]);
        assert.match(proposal.summary, /inside the selected box/);
    });
});

test("AI rejects a video inside a box when no single text box is selected", async () => {
    await assert.rejects(new AiBoardService().propose(
        "put a random youtube video inside this box", [rectangle], viewport),
    (error: Error & { details?: string }) => error.details?.includes("Select one text box") === true);
});

test("AI rejects translation edits targeting unselected text", async () => {
    const note: BoardObject = { id: "text-1", type: "text", x: 30, y: 40,
        width: 250, height: 250, rotation: 0, text: "Hello world",
        fontSize: 24, fontFamily: "Arial", fontWeight: 500, fill: "#1E3A5F" };
    await withModelOutput({ operations: [{ action: "update", objectType: "text",
        targetId: "another", text: "Tere maailm" }] }, async () => {
        await assert.rejects(new AiBoardService().propose(
            "Translate the selected text into Estonian", [note], viewport), /Invalid input/);
    });
});

test("AI asks for a selection before translating this", async () => {
    await assert.rejects(new AiBoardService().propose(
        "Translate this into Estonian", [], viewport), /Invalid input/);
});

test("AI does not replace a selected object for an explicit edit request", async () => {
    await withModelOutput({ operations: [{ action: "create", objectType: "rectangle",
        x: 30, y: 40 }] }, async () => {
        await assert.rejects(new AiBoardService().propose(
            "Edit this rectangle to be orange", [rectangle], viewport), /Invalid input/);
    });
});

test("AI normalizes small sizes and degree-style rotations in a selected edit", async () => {
    const triangle: BoardObject = { ...rectangle, id: "triangle", type: "triangle" };
    await withModelOutput({ summary: "Tilt and shrink the triangle", operations: [{
        action: "update", objectType: "triangle", targetId: "triangle",
        width: 10, height: 8, rotation: 15,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Make a small angle", [triangle], viewport);
        const command = proposal.commands[0];
        assert.equal(command?.type, "updateBoardObject");
        if (command?.type === "updateBoardObject") {
            const updates = command.updates as Record<string, unknown>;
            assert.equal(updates.width, 20);
            assert.equal(updates.height, 20);
            assert.equal(typeof updates.rotation, "number");
            assert.ok(Math.abs((updates.rotation as number) - Math.PI / 12) < 0.00001);
        }
    });
});

test("AI rejects nonnumeric geometry", async () => {
    await withModelOutput({ summary: "Resize", operations: [{
        action: "update", objectType: "rectangle", targetId: "selected", width: "tiny",
    }] }, async () => {
        await assert.rejects(
            new AiBoardService().propose("Resize", [rectangle], viewport),
            /Invalid input/,
        );
    });
});

test("AI creates labeled cards with an arrow pointing from the first to the second", async () => {
    await withModelOutput({ summary: "Two ideas", operations: [
        { action: "create", objectType: "card", ref: "first", x: 80, y: 100,
            width: 220, height: 110, text: "Cats" },
        { action: "create", objectType: "card", ref: "second", x: 500, y: 100,
            width: 220, height: 110, text: "Dogs" },
        { action: "create", objectType: "connector", fromRef: "first", toRef: "second" },
    ] }, async () => {
        const proposal = await new AiBoardService().propose("Connect cats to dogs", [], viewport);
        const objects = proposal.commands.map(command => command.type === "createBoardObject" ? command.boardObject : null);
        assert.deepEqual(objects.map(object => object?.type), ["arrow", "rectangle", "text", "rectangle", "text"]);
        const [arrow, first, firstLabel, second, secondLabel] = objects;
        assert.ok(arrow?.type === "arrow" && first?.type === "rectangle" &&
            firstLabel?.type === "text" && second?.type === "rectangle" && secondLabel?.type === "text");
        assert.equal(firstLabel.text, "Cats");
        assert.ok(firstLabel.x > first.x && firstLabel.x + firstLabel.width < first.x + first.width);
        assert.equal(secondLabel.text, "Dogs");
        assert.ok(arrow.x + arrow.width / 2 < second.x);
        assert.ok(Math.abs(Math.abs(arrow.rotation) - Math.PI) < 0.00001);
        assert.ok(arrow.width > arrow.height);
    });
});

test("AI separates overlapping cards before adding their labels", async () => {
    await withModelOutput({ summary: "Two cards", operations: [
        { action: "create", objectType: "card", ref: "one", x: 100, y: 100,
            width: 200, height: 100, text: "One" },
        { action: "create", objectType: "card", ref: "two", x: 100, y: 100,
            width: 200, height: 100, text: "Two" },
    ] }, async () => {
        const proposal = await new AiBoardService().propose("Make two cards", [], viewport);
        const cards = proposal.commands.flatMap(command => command.type === "createBoardObject" &&
            command.boardObject.type === "rectangle" ? [command.boardObject] : []);
        assert.equal(cards.length, 2);
        const [a, b] = cards;
        assert.ok(a?.type === "rectangle" && b?.type === "rectangle");
        assert.ok(a.x + a.width + 48 <= b.x || b.x + b.width + 48 <= a.x ||
            a.y + a.height + 48 <= b.y || b.y + b.height + 48 <= a.y);
    });
});

test("AI cannot connect an object outside the selection", async () => {
    await withModelOutput({ summary: "Connect", operations: [{
        action: "connect", objectType: "connector", fromRef: "selected", toRef: "other",
    }] }, async () => {
        await assert.rejects(new AiBoardService().propose("Connect them", [rectangle], viewport), /Invalid input/);
    });
});

test("AI corrects a standalone arrow's direction and thickness", async () => {
    await withModelOutput({ summary: "Arrow", operations: [{
        action: "create", objectType: "arrow", x: 100, y: 100,
        width: 200, height: 100, rotation: 0,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Add a right arrow", [], viewport);
        const command = proposal.commands[0];
        assert.ok(command?.type === "createBoardObject" && command.boardObject.type === "arrow");
        const arrow = command.boardObject;
        assert.equal(arrow.height, 36);
        assert.equal(arrow.rotation, -Math.PI);
        assert.equal(arrow.x, 100);
        assert.equal(arrow.y, 132);
    });
});

test("AI points a vertical connector toward the lower card", async () => {
    await withModelOutput({ summary: "Downward flow", operations: [
        { action: "create", objectType: "card", ref: "top", x: 100, y: 50,
            width: 200, height: 100, text: "Start" },
        { action: "create", objectType: "card", ref: "bottom", x: 100, y: 360,
            width: 200, height: 100, text: "Finish" },
        { action: "connect", objectType: "connector", fromRef: "top", toRef: "bottom" },
    ] }, async () => {
        const proposal = await new AiBoardService().propose("Create a downward flow", [], viewport);
        const command = proposal.commands[0];
        assert.ok(command?.type === "createBoardObject" && command.boardObject.type === "arrow");
        assert.ok(Math.abs(command.boardObject.rotation + Math.PI / 2) < 0.00001);
        assert.ok(command.boardObject.width > command.boardObject.height);
    });
});

test("AI puts text above a labeled circle", async () => {
    await withModelOutput({ summary: "Cat circle", operations: [{
        action: "create", objectType: "circle", x: 300, y: 240,
        radius: 80, text: "Cat",
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Put cat in a circle", [], viewport);
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject" ? [command.boardObject] : []);
        assert.deepEqual(objects.map(object => object.type), ["circle", "text"]);
        const [circle, label] = objects;
        assert.ok(circle?.type === "circle" && label?.type === "text");
        assert.equal(label.text, "Cat");
        assert.ok(Math.abs((label.x + label.width / 2) - circle.x) < 0.00001);
        assert.ok(Math.abs((label.y + label.height / 2) - circle.y) < 0.00001);
    });
});

test("AI can connect a new card to a selected object without editing it", async () => {
    await withModelOutput({ summary: "Extend the board", operations: [
        { action: "create", objectType: "card", ref: "new", x: 350, y: 100,
            width: 220, height: 100, text: "Next" },
        { action: "create", objectType: "connector", fromRef: "selected", toRef: "new" },
    ] }, async () => {
        const proposal = await new AiBoardService().propose("Connect a new step", [rectangle], viewport);
        assert.deepEqual(proposal.sourceObjects, [rectangle]);
        assert.deepEqual(proposal.commands.map(command => command.type === "createBoardObject"
            ? command.boardObject.type : command.type), ["arrow", "rectangle", "text"]);
        assert.ok(proposal.commands.every(command => command.type === "createBoardObject"));
    });
});

test("AI aligns offscreen card positions inside the available viewport", async () => {
    await withModelOutput({ summary: "Three steps", operations: [
        { action: "create", objectType: "card", ref: "a", x: 2000, y: -300, width: 220, height: 100, text: "A" },
        { action: "create", objectType: "card", ref: "b", x: -800, y: 900, width: 220, height: 100, text: "B" },
        { action: "create", objectType: "card", ref: "c", x: 4000, y: 50, width: 220, height: 100, text: "C" },
    ] }, async () => {
        const proposal = await new AiBoardService().propose("Create three steps", [], viewport);
        const cards = proposal.commands.flatMap(command => command.type === "createBoardObject" &&
            command.boardObject.type === "rectangle" ? [command.boardObject] : []);
        assert.equal(cards.length, 3);
        for (const card of cards) {
            assert.ok(card.type === "rectangle");
            assert.ok(card.x >= viewport.x && card.y >= viewport.y);
            assert.ok(card.x + card.width <= viewport.x + viewport.width);
            assert.ok(card.y + card.height <= viewport.y + viewport.height);
        }
        assert.ok(cards.every(card => card.type === "rectangle" && card.y === cards[0]?.y));
    });
});

test("AI uses a vertical layout when the viewport is narrow", async () => {
    await withModelOutput({ summary: "Three steps", operations: [
        { action: "create", objectType: "card", x: 10, y: 10, width: 220, height: 100, text: "A" },
        { action: "create", objectType: "card", x: 300, y: 10, width: 220, height: 100, text: "B" },
        { action: "create", objectType: "card", x: 600, y: 10, width: 220, height: 100, text: "C" },
    ] }, async () => {
        const proposal = await new AiBoardService().propose("Create three steps", [],
            { x: 0, y: 0, width: 320, height: 700 });
        const cards = proposal.commands.flatMap(command => command.type === "createBoardObject" &&
            command.boardObject.type === "rectangle" ? [command.boardObject] : []);
        assert.equal(cards.length, 3);
        assert.ok(cards.every(card => card.type === "rectangle" && card.x === cards[0]?.x));
        assert.ok(cards[0]!.y < cards[1]!.y && cards[1]!.y < cards[2]!.y);
    });
});

test("AI reserves the top of the viewport for a heading", async () => {
    await withModelOutput({ summary: "Plan", operations: [
        { action: "create", objectType: "text", text: "Plan", x: 2000, y: 2000 },
        { action: "create", objectType: "card", text: "Step one", x: 50, y: 50 },
    ] }, async () => {
        const proposal = await new AiBoardService().propose("Create a plan", [], viewport);
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject" ? [command.boardObject] : []);
        const heading = objects.find(object => object.type === "text" && object.text === "Plan");
        const card = objects.find(object => object.type === "rectangle");
        assert.ok(heading?.type === "text" && card?.type === "rectangle");
        assert.ok(heading.y + heading.height < card.y);
        assert.ok(heading.x >= 0 && heading.x + heading.width <= viewport.width);
    });
});

test("AI keeps a rotated card's visible corners inside the viewport", async () => {
    await withModelOutput({ summary: "Tilted card", operations: [{
        action: "create", objectType: "card", x: 900, y: 900,
        width: 220, height: 100, rotation: Math.PI / 4, text: "Tilted",
    }] }, async () => {
        const smallViewport = { x: 0, y: 0, width: 200, height: 200 };
        const proposal = await new AiBoardService().propose("Create a tilted card", [], smallViewport);
        const card = proposal.commands.find(command => command.type === "createBoardObject" &&
            command.boardObject.type === "rectangle");
        assert.ok(card?.type === "createBoardObject");
        const bounds = visualBox(card.boardObject)!;
        assert.ok(bounds.x >= 0 && bounds.y >= 0);
        assert.ok(bounds.x + bounds.width <= 200.00001);
        assert.ok(bounds.y + bounds.height <= 200.00001);
    });
});

test("AI rejects a layout when the supplied planning region is too small", async () => {
    await withModelOutput({ summary: "Three cards", operations: [
        { action: "create", objectType: "card", text: "One" },
        { action: "create", objectType: "card", text: "Two" },
        { action: "create", objectType: "card", text: "Three" },
    ] }, async () => {
        await assert.rejects(
            new AiBoardService().propose("Create three cards", [], { x: 0, y: 0, width: 100, height: 100 }),
            /Invalid input/,
        );
    });
});

test("AI uses unselected objects as layout obstacles without sending them to Gemini", async () => {
    const obstacle: BoardObject = { ...rectangle, id: "hidden-board-object",
        x: 0, y: 0, width: 400, height: 600 };
    await withModelOutput({ summary: "One card", operations: [{
        action: "create", objectType: "card", text: "New idea", x: 10, y: 10,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a card", [], viewport, [obstacle]);
        const card = proposal.commands.find(command => command.type === "createBoardObject" &&
            command.boardObject.type === "rectangle");
        assert.ok(card?.type === "createBoardObject" && card.boardObject.type === "rectangle");
        assert.ok(card.boardObject.x >= obstacle.x + obstacle.width);
        assert.deepEqual(proposal.sourceObjects, []);
    }, request => {
        assert.equal(JSON.stringify(request.contents).includes(obstacle.id), false);
    });
});

test("AI accepts a ten-stop route with travel time labels", async () => {
    const stops = Array.from({ length: 10 }, (_, index) => ({
        action: "create", objectType: "card", ref: `stop-${index}`,
        x: index * 260, y: 80, width: 220, height: 100, text: `Country ${index + 1}`,
    }));
    const legs = Array.from({ length: 9 }, (_, index) => ({
        action: "create", objectType: "connector",
        fromRef: `stop-${index}`, toRef: `stop-${index + 1}`,
        text: "Approx. 4h drive",
    }));
    await withModelOutput({ operations: [...stops, ...legs] }, async () => {
        const proposal = await new AiBoardService().propose("Create a ten-country route", [],
            { x: 0, y: 0, width: 1100, height: 700 });
        assert.equal(proposal.commands.length, 38);
        assert.equal(proposal.summary, "Preview with 19 steps");
        const created = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        assert.equal(created.filter(object => object.type === "rectangle").length, 10);
        assert.equal(created.filter(object => object.type === "arrow").length, 9);
        assert.equal(created.filter(object => object.type === "text").length, 19);
    });
});

test("seven-day Europe travel benchmark uses short pencil-style route arrows", async () => {
    const benchmark = "Create a simple 7-day travel plan across Europe, starting in Tallinn, Estonia. " +
        "Requirements: Visit 4 cities: Tallinn, Riga, Warsaw, and Berlin. Travel between cities using buses or trains. " +
        "Spend at least one day in each city. Suggest 2–3 popular attractions in each city. " +
        "Include an estimated daily budget for food, accommodation, and transportation. " +
        "Keep the total budget under €1,000 per person. Present the itinerary in a table with columns: " +
        "Day, City, Activities, Transportation, and Estimated Cost. At the end, calculate the total estimated cost " +
        "of the trip. Important instructions: Keep the plan realistic and easy to follow. Use approximate prices " +
        "rather than inventing exact ticket prices. Do not include flights. Do not include explanations outside the travel plan.";
    await withModelOutput({ summary: "Seven-day itinerary", operations: [
        { action: "create", objectType: "card", ref: "tallinn", text: "Tallinn", x: 0, y: 0 },
        { action: "create", objectType: "card", ref: "riga", text: "Riga", x: 260, y: 0 },
        { action: "create", objectType: "card", ref: "warsaw", text: "Warsaw", x: 520, y: 0 },
        { action: "create", objectType: "card", ref: "berlin", text: "Berlin", x: 780, y: 0 },
        { action: "connect", objectType: "connector", fromRef: "tallinn", toRef: "riga", text: "Bus, approx. 4 h" },
        { action: "connect", objectType: "connector", fromRef: "riga", toRef: "warsaw", text: "Bus, approx. 9 h" },
        { action: "connect", objectType: "connector", fromRef: "warsaw", toRef: "berlin", text: "Train, approx. 6 h" },
    ] }, async () => {
        const proposal = await new AiBoardService().propose(benchmark, [],
            { x: 0, y: 0, width: 1100, height: 700 });
        const created = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        const arrows = created.filter(object => object.type === "stroke");
        assert.equal(arrows.length, 3);
        assert.equal(created.filter(object => object.type === "arrow").length, 0);
        assert.equal(created.filter(object => object.type === "text").length, 7);
        for (const arrow of arrows) {
            assert.ok(arrow.type === "stroke");
            assert.deepEqual(arrow.breaks, [2, 4]);
            assert.equal(arrow.points.length, 6);
            assert.ok(Math.hypot(arrow.points[1]!.x - arrow.points[0]!.x,
                arrow.points[1]!.y - arrow.points[0]!.y) <= 105.001);
        }
    });
});

test("travel plans also shorten a standalone arrow proposed by Gemini", async () => {
    await withModelOutput({ summary: "Route", operations: [{
        action: "create", objectType: "arrow", x: 20, y: 180,
        width: 900, height: 100, rotation: 0,
    }] }, async () => {
        const proposal = await new AiBoardService().propose("Create a travel plan", [], viewport);
        const command = proposal.commands[0];
        assert.ok(command?.type === "createBoardObject" && command.boardObject.type === "stroke");
        const points = command.boardObject.points;
        assert.ok(Math.hypot(points[1]!.x - points[0]!.x,
            points[1]!.y - points[0]!.y) <= 105.001);
        assert.ok(points.every(point => point.x >= 0 && point.x <= viewport.width &&
            point.y >= 0 && point.y <= viewport.height));
    });
});

test("AI reports oversized responses clearly", async () => {
    await withModelOutput({ summary: "Too much", operations: Array.from({ length: 41 }, () => ({
        action: "create", objectType: "card", text: "Stop",
    })) }, async () => {
        await assert.rejects(new AiBoardService().propose("Make many stops", [], viewport),
            /Invalid input/);
    });
});

test("AI places travel-time text near the connector without covering cards", async () => {
    await withModelOutput({ summary: "Route", operations: [
        { action: "create", objectType: "card", ref: "a", text: "Estonia", x: 80, y: 100 },
        { action: "create", objectType: "card", ref: "b", text: "Latvia", x: 500, y: 100 },
        { action: "create", objectType: "connector", fromRef: "a", toRef: "b", text: "Approx. 4h drive" },
    ] }, async () => {
        const proposal = await new AiBoardService().propose("Create a route", [], viewport);
        const objects = proposal.commands.flatMap(command => command.type === "createBoardObject"
            ? [command.boardObject] : []);
        const travelTime = objects.find(object => object.type === "text" && object.text === "Approx. 4h drive");
        const cards = objects.filter(object => object.type === "rectangle");
        assert.ok(travelTime?.type === "text");
        assert.ok(travelTime.x >= 0 && travelTime.y >= 0);
        assert.ok(travelTime.x + travelTime.width <= viewport.width);
        assert.ok(travelTime.y + travelTime.height <= viewport.height);
        for (const card of cards) {
            assert.ok(card.type === "rectangle");
            assert.ok(travelTime.x + travelTime.width <= card.x || card.x + card.width <= travelTime.x ||
                travelTime.y + travelTime.height <= card.y || card.y + card.height <= travelTime.y);
        }
    });
});
