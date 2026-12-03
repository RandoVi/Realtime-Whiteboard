import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { AiBoardService } from "./AiBoardService";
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
        return new Response(JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] } }],
        }), { status: 200 });
    };
    try { await run(); }
    finally {
        globalThis.fetch = previousFetch;
        if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = previousKey;
    }
}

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

test("AI asks for more visible space instead of placing cards outside a tiny viewport", async () => {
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
