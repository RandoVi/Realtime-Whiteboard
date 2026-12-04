import assert from "node:assert/strict";
import { test } from "node:test";
import { validateTextbox } from "./validateTextbox";
import { validateTextboxUpdate } from "./validateTextboxUpdate";
import type { BoardObjectDTO } from "../../../modules/board/dto/BoardObjectDTO";

const textbox: BoardObjectDTO = {
    id: "note", type: "textbox", x: 0, y: 0, width: 250, height: 250,
    rotation: 0, text: "Note", fontSize: 24, fontFamily: "Inter",
    fontWeight: 500, fill: "#1E3A5F", background: "#FEF3C7",
};

test("textbox borders are optional and preserved when present", () => {
    assert.equal(validateTextbox(textbox).stroke, undefined);
    const bordered = validateTextbox({ ...textbox, stroke: "#1E3A5F", strokeWidth: 2 });
    assert.equal(bordered.stroke, "#1E3A5F");
    assert.equal(bordered.strokeWidth, 2);
    assert.doesNotThrow(() => validateTextboxUpdate({ strokeWidth: 0 }));
});

test("textbox border widths stay within supported bounds", () => {
    assert.throws(() => validateTextbox({ ...textbox, stroke: "#1E3A5F", strokeWidth: -1 }));
    assert.throws(() => validateTextbox({ ...textbox, stroke: "#1E3A5F" }));
    assert.throws(() => validateTextboxUpdate({ strokeWidth: 51 }));
});
