import assert from "node:assert/strict";
import { test } from "node:test";
import { validateTextRuns } from "./validateTextRuns";
import { validateText } from "./validateText";

test("accepts ordered styled ranges within the text", () => {
    assert.doesNotThrow(() => validateTextRuns([
        { start: 0, end: 4, fill: "#1E3A5F", fontWeight: 700 },
        { start: 5, end: 12, fontFamily: "monospace", fontSize: 18,
            fontStyle: "italic", textDecoration: "underline" },
    ], 12));
});

test("rejects overlapping or out-of-bounds ranges", () => {
    assert.throws(() => validateTextRuns([
        { start: 0, end: 5 }, { start: 4, end: 8 },
    ], 10));
    assert.throws(() => validateTextRuns([{ start: 0, end: 11 }], 10));
    assert.throws(() => validateTextRuns([{ start: 0, end: 4, fontStyle: "curved" as "italic" }], 10));
    assert.throws(() => validateTextRuns([{ start: 0, end: 4,
        textDecoration: "strike" as "underline" }], 10));
});

test("text creation keeps styled ranges and background", () => {
    const object = validateText({ id: "tree", type: "text", x: 0, y: 0,
        width: 400, height: 100, rotation: 0, fill: "#1E3A5F",
        text: "Root\nBranch", fontSize: 16, fontFamily: "monospace", fontWeight: 400,
        background: "#FFF8F1", textDecoration: "underline",
        runs: [{ start: 5, end: 11, fill: "#F97316", fontStyle: "italic",
            textDecoration: "none" }],
    });
    assert.deepEqual(object.runs, [{ start: 5, end: 11, fill: "#F97316",
        fontStyle: "italic", textDecoration: "none" }]);
    assert.equal(object.background, "#FFF8F1");
    assert.equal(object.textDecoration, "underline");
});

test("text creation preserves optional border settings", () => {
    const object = validateText({ id: "label", type: "text", x: 0, y: 0,
        width: 200, height: 50, rotation: 0, fill: "#1E3A5F",
        text: "Hello", fontSize: 16, fontFamily: "Arial", fontWeight: 400,
        stroke: "#F97316", strokeWidth: 2,
    });
    assert.equal(object.stroke, "#F97316");
    assert.equal(object.strokeWidth, 2);
});
