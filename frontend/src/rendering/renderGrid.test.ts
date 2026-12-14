import { expect, it, vi } from "vitest";
import { renderGrid } from "./renderGrid";

function canvasContext() {
  return {
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
  } as unknown as CanvasRenderingContext2D;
}

it("draws full grid lines aligned with world coordinates", () => {
  const ctx = canvasContext();
  renderGrid(ctx, { scale: 2, offsetX: 10, offsetY: 20 }, { width: 100, height: 100 }, "#aaa", "full");

  expect(ctx.moveTo).toHaveBeenCalledWith(10, 0);
  expect(ctx.lineTo).toHaveBeenCalledWith(10, 100);
  expect(ctx.moveTo).toHaveBeenCalledWith(0, 20);
  expect(ctx.lineTo).toHaveBeenCalledWith(100, 20);
  expect(ctx.stroke).toHaveBeenCalledOnce();
});

it("skips all grid drawing when the grid is hidden", () => {
  const ctx = canvasContext();
  renderGrid(ctx, { scale: 1, offsetX: 0, offsetY: 0 }, { width: 100, height: 100 }, "#aaa", "none");

  expect(ctx.beginPath).not.toHaveBeenCalled();
  expect(ctx.stroke).not.toHaveBeenCalled();
});
