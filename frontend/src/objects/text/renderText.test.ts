import { expect, it, vi } from "vitest";
import type { CanvasText } from "@common/shapes/CanvasText";
import { renderText } from "./renderText";

function render(align?: CanvasText["textAlign"]) {
    const fillText = vi.fn();
    const context = {
        save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
        beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), fillText, strokeText: vi.fn(),
        measureText: (value: string) => ({ width: value.length * 8 }),
        textAlign: "center",
    } as unknown as CanvasRenderingContext2D;
    const text: CanvasText = {
        id: "tree-line", type: "text", x: 0, y: 0, width: 300, height: 30,
        rotation: 0, text: "├── Planning", fontSize: 16,
        fontFamily: "monospace", fontWeight: 400, fill: "#1E3A5F",
        ...(align ? { textAlign: align } : {}),
    };
    renderText(context, text, { scale: 1, offsetX: 0, offsetY: 0 });
    return { context, fillText };
}

it("left aligns tree text at a fixed inset and keeps normal text centered", () => {
    const left = render("left");
    expect(left.context.textAlign).toBe("left");
    expect(left.fillText).toHaveBeenCalledWith("├── Planning", -138, 0);

    const centered = render();
    expect(centered.context.textAlign).toBe("center");
    expect(centered.fillText).toHaveBeenCalledWith("├── Planning", 0, 0);
});

it("draws a contrasting outline beneath transparent text", () => {
    const calls: string[] = [];
    const context = {
        save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
        beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(),
        measureText: (value: string) => ({ width: value.length * 8 }),
        strokeStyle: "", fillStyle: "", lineWidth: 0,
        strokeText(this: CanvasRenderingContext2D) {
            calls.push(`outline:${this.strokeStyle}`);
        },
        fillText(this: CanvasRenderingContext2D) {
            calls.push(`ink:${this.fillStyle}`);
        },
    } as unknown as CanvasRenderingContext2D;
    const object: CanvasText = {
        id: "text", type: "text", x: 0, y: 0, width: 200, height: 50,
        rotation: 0, text: "Hello", fontSize: 16,
        fontFamily: "Arial", fontWeight: 400, fill: "#E5E7EB",
    };

    renderText(context, object, { scale: 1, offsetX: 0, offsetY: 0 });
    expect(calls).toEqual(["outline:#111827", "ink:#E5E7EB"]);
    expect(context.lineWidth).toBeGreaterThan(0);
});

it("renders multiple colored, bold and italic lines from one text object", () => {
    const calls: { text: string; color: string; x: number; font: string }[] = [];
    const context = {
        save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
        beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), fillRect: vi.fn(), strokeText: vi.fn(),
        measureText: (value: string) => ({ width: value.length * 8 }),
        fillStyle: "",
        font: "",
        fillText(this: { fillStyle: string; font: string }, value: string, x: number) {
            calls.push({ text: value, color: this.fillStyle, x,
                font: this.font });
        },
    } as unknown as CanvasRenderingContext2D;
    const tree: CanvasText = {
        id: "tree", type: "text", x: 0, y: 0, width: 400, height: 100,
        rotation: 0, text: "Root\n├── Branch", fontSize: 16,
        fontFamily: "monospace", fontWeight: 400, fill: "#1E3A5F",
        textAlign: "left", background: "#FFF8F1",
        runs: [{ start: 5, end: 15, fill: "#F97316", fontWeight: 700,
            fontStyle: "italic", textDecoration: "underline" }],
    };
    renderText(context, tree, { scale: 1, offsetX: 0, offsetY: 0 });
    expect(context.fillRect).toHaveBeenCalledTimes(3);
    expect(context.fillRect).toHaveBeenCalledWith(-188, expect.any(Number), 80, expect.any(Number));
    expect(calls).toEqual([
        { text: "Root", color: "#1E3A5F", x: -188, font: "normal 400 16px monospace" },
        { text: "├── Branch", color: "#F97316", x: -188, font: "italic 700 16px monospace" },
    ]);
});

it("underlines a plain text object without styled ranges", () => {
    const rectangles: { color: string; width: number }[] = [];
    const fillRect = vi.fn(function (this: CanvasRenderingContext2D,
        _x: number, _y: number, width: number) {
        rectangles.push({ color: this.fillStyle as string, width });
    });
    const context = {
        save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
        beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), fillRect,
        fillText: vi.fn(), strokeText: vi.fn(), measureText: (value: string) => ({ width: value.length * 8 }),
    } as unknown as CanvasRenderingContext2D;
    const object: CanvasText = {
        id: "text", type: "text", x: 0, y: 0, width: 200, height: 50,
        rotation: 0, text: "Hello", fontSize: 16,
        fontFamily: "Arial", fontWeight: 400, fill: "#1E3A5F",
        textDecoration: "underline",
    };
    renderText(context, object, { scale: 1, offsetX: 0, offsetY: 0 });
    expect(rectangles[0].color).toBe("#FFFFFF");
    expect(rectangles[0].width).toBeGreaterThan(40);
    expect(rectangles[1]).toEqual({ color: "#1E3A5F", width: 40 });
    expect(fillRect).toHaveBeenCalledWith(-20, expect.any(Number), 40, expect.any(Number));
});

it("draws an optional border inside the text object bounds", () => {
    const strokeRect = vi.fn(function (this: CanvasRenderingContext2D) {
        expect(this.strokeStyle).toBe("#F97316");
        expect(this.lineWidth).toBe(2);
    });
    const context = {
        save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
        beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), fillText: vi.fn(), strokeText: vi.fn(),
        strokeRect,
        measureText: (value: string) => ({ width: value.length * 8 }),
        strokeStyle: "", lineWidth: 0,
    } as unknown as CanvasRenderingContext2D;
    const object: CanvasText = {
        id: "text", type: "text", x: 0, y: 0, width: 200, height: 50,
        rotation: 0, text: "Hello", fontSize: 16,
        fontFamily: "Arial", fontWeight: 400, fill: "#1E3A5F",
        stroke: "#F97316", strokeWidth: 2,
    };
    renderText(context, object, { scale: 1, offsetX: 0, offsetY: 0 });
    expect(strokeRect).toHaveBeenCalledWith(-99, -24, 198, 48);
});
