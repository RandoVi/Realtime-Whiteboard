import { afterEach, expect, it, vi } from "vitest";
import type { CanvasText } from "@common/shapes/CanvasText";
import { getMinimumTextSize } from "./getMinimumTextSize";

afterEach(() => vi.unstubAllGlobals());

it("reserves height for a larger font in one styled range", () => {
    const context = {
        font: "",
        measureText(value: string) {
            const size = Number(this.font.match(/(\d+(?:\.\d+)?)px/)?.[1] ?? 16);
            return { width: value.length * size * 0.6 };
        },
    };
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
    const text: CanvasText = {
        id: "rich", type: "text", x: 0, y: 0, width: 400, height: 50,
        rotation: 0, text: "Small\nLarge", fontSize: 16,
        fontFamily: "monospace", fontWeight: 400, fill: "#1E3A5F",
        runs: [{ start: 6, end: 11, fontSize: 32 }],
    };
    expect(getMinimumTextSize(text, text.width).height).toBeGreaterThan(16 * 1.35 * 2 + 28);
});
