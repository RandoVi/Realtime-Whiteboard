import { expect, it, vi } from "vitest";
import type { Stroke } from "@common/shapes";
import { renderStroke } from "./renderStroke";

it("starts a new canvas path segment at each break", () => {
  const moveTo = vi.fn();
  const lineTo = vi.fn();
  const context = {
    beginPath: vi.fn(), moveTo, lineTo, stroke: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
  const stroke: Stroke = {
    id: "stroke-1", type: "stroke",
    points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 0 }],
    breaks: [2], stroke: "#000000", strokeWidth: 2,
  };
  renderStroke(context, stroke, { scale: 1, offsetX: 0, offsetY: 0 });
  expect(moveTo.mock.calls).toEqual([[0, 0], [20, 0]]);
  expect(lineTo.mock.calls).toEqual([[10, 0], [30, 0]]);
});

it("renders isolated stroke points as visible dots", () => {
  const arc = vi.fn();
  const fill = vi.fn();
  const context = {
    beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    stroke: vi.fn(), arc, fill,
  } as unknown as CanvasRenderingContext2D;
  const stroke: Stroke = {
    id: "stroke-1", type: "stroke",
    points: [{ x: 5, y: 10 }, { x: 30, y: 40 }],
    breaks: [1], stroke: "#123456", strokeWidth: 6,
  };
  renderStroke(context, stroke, { scale: 1, offsetX: 0, offsetY: 0 });
  expect(arc.mock.calls).toEqual([
    [5, 10, 3, 0, Math.PI * 2],
    [30, 40, 3, 0, Math.PI * 2],
  ]);
  expect(fill).toHaveBeenCalledTimes(2);
  expect(context.fillStyle).toBe("#123456");

  arc.mockClear();
  fill.mockClear();
  renderStroke(context, { ...stroke, points: [{ x: 5, y: 10 }], breaks: [] },
    { scale: 1, offsetX: 0, offsetY: 0 });
  expect(arc).toHaveBeenCalledOnce();
  expect(fill).toHaveBeenCalledOnce();
});
