import { expect, it } from "vitest";
import type { CanvasText, TextStyleRun } from "@common/shapes/CanvasText";
import { allTextHasStyle, applyTextStyle, uniformTextStyle } from "./richText";

const base: CanvasText = {
    id: "text", type: "text", x: 0, y: 0, width: 100, height: 30,
    rotation: 0, text: "Hello", fontSize: 16, fontFamily: "Arial",
    fontWeight: 400, fontStyle: "normal", textDecoration: "none", fill: "#1F2937",
};

it("recognizes formatting stored in runs when reopening a text object", () => {
    const content = { text: "Hello", runs: [{ start: 0, end: 5, fontWeight: 700,
        fontStyle: "italic" as const, textDecoration: "underline" as const }] };
    expect(allTextHasStyle(base, content, "fontWeight", value => Number(value) >= 600)).toBe(true);
    expect(allTextHasStyle(base, content, "fontStyle", value => value === "italic")).toBe(true);
    expect(allTextHasStyle(base, content, "textDecoration", value => value === "underline")).toBe(true);
});

it("treats mixed formatting as off for an all-text toggle", () => {
    const content = { text: "Hello", runs: [{ start: 0, end: 2, fontWeight: 700 }] };
    expect(allTextHasStyle(base, content, "fontWeight", value => Number(value) >= 600)).toBe(false);
    expect(allTextHasStyle(base, content, "fontWeight", value => Number(value) >= 600, 0, 2)).toBe(true);
    expect(uniformTextStyle(base, content, "fontWeight")).toBeUndefined();
    expect(uniformTextStyle(base, content, "fontWeight", 0, 2)).toBe(700);
});

it("keeps selected formatting flat through repeated on, off, on toggles", () => {
    let content = { text: "Hello", runs: [] as TextStyleRun[] };
    const toggle = (style: { fontWeight?: number; fontStyle?: "normal" | "italic";
        textDecoration?: "none" | "underline" }) => {
        content = { ...content, runs: applyTextStyle(content, style, 0, 5) };
    };
    toggle({ fontWeight: 700 });
    toggle({ fontStyle: "italic" });
    toggle({ textDecoration: "underline" });
    toggle({ fontWeight: 400 });
    toggle({ fontStyle: "normal" });
    toggle({ textDecoration: "none" });
    expect(allTextHasStyle(base, content, "fontWeight", value => Number(value) >= 600)).toBe(false);
    expect(allTextHasStyle(base, content, "fontStyle", value => value === "italic")).toBe(false);
    expect(allTextHasStyle(base, content, "textDecoration", value => value === "underline")).toBe(false);
    toggle({ fontWeight: 700 });
    toggle({ fontStyle: "italic" });
    toggle({ textDecoration: "underline" });
    expect(content.runs).toEqual([{ start: 0, end: 5, fontWeight: 700,
        fontStyle: "italic", textDecoration: "underline" }]);
});

it("clears only the changed property when formatting the entire text", () => {
    const content = { text: "Hello", runs: [{ start: 0, end: 5,
        fontWeight: 700, fill: "#FF0000" }] };
    expect(applyTextStyle(content, { fontWeight: 400 }, 0, 5, true))
        .toEqual([{ start: 0, end: 5, fill: "#FF0000" }]);
});

it("can turn a selected underline off and back on when the base text is underlined", () => {
    const underlined = { ...base, textDecoration: "underline" as const };
    let content = { text: "Hello", runs: [] as TextStyleRun[] };
    content = { ...content, runs: applyTextStyle(content, { textDecoration: "none" }, 1, 4) };
    expect(allTextHasStyle(underlined, content, "textDecoration",
        value => value === "underline", 1, 4)).toBe(false);
    expect(allTextHasStyle(underlined, content, "textDecoration",
        value => value === "underline", 0, 1)).toBe(true);
    content = { ...content, runs: applyTextStyle(content, { textDecoration: "underline" }, 1, 4) };
    expect(allTextHasStyle(underlined, content, "textDecoration",
        value => value === "underline", 1, 4)).toBe(true);
});
