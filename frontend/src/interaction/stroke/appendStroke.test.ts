import { expect, it, vi } from "vitest";
import type { Stroke } from "@common/shapes";
import type { CanvasInteractionContext } from "../CanvasInteractionContext";
import { beginAppendStroke, finishAppendStroke, updateAppendStroke } from "./appendStroke";

it("appends a disconnected line with a live preview and one committed update", () => {
  const stroke: Stroke = {
    id: "stroke-1", type: "stroke",
    points: [{ x: 0, y: 0 }, { x: 20, y: 0 }],
    stroke: "#000000", strokeWidth: 2,
  };
  const execute = vi.fn();
  const send = vi.fn();
  const context = {
    canvas: { style: {} },
    interactionRef: { current: { type: "idle" } },
    getSelectedObject: () => stroke,
    editor: { execute },
    presence: { send },
    requestRender: vi.fn(),
  } as unknown as CanvasInteractionContext;

  expect(beginAppendStroke({ world: { x: 80, y: 0 }, context })).toBe(false);
  stroke.continuousDraw = true;
  expect(beginAppendStroke({ world: { x: 80, y: 0 }, context })).toBe(true);
  expect(updateAppendStroke({ world: { x: 100, y: 0 }, context, constrain: false })).toBe(true);
  expect(stroke.points).toHaveLength(2);
  expect(send).toHaveBeenCalledWith({
    type: "objectPreview", previewType: "update",
    objects: [{ boardObjectId: stroke.id, updates: {
      points: [...stroke.points, { x: 80, y: 0 }, { x: 100, y: 0 }],
      breaks: [2],
    } }],
  });
  expect(finishAppendStroke(context)).toBe(true);
  expect(execute).toHaveBeenCalledOnce();
  expect(execute).toHaveBeenCalledWith({
    type: "updateBoardObject", boardObjectId: stroke.id,
    updates: { points: [...stroke.points, { x: 80, y: 0 }, { x: 100, y: 0 }], breaks: [2] },
  });
  expect(context.interactionRef.current.type).toBe("idle");
});

it("uses the stroke's continuous draw setting without Alt", () => {
  const stroke: Stroke = {
    id: "stroke-1", type: "stroke", points: [{ x: 0, y: 0 }],
    stroke: "#000000", strokeWidth: 2, continuousDraw: true,
  };
  const context = {
    canvas: { style: {} },
    interactionRef: { current: { type: "idle" } },
    getSelectedObject: () => stroke,
    presence: { send: vi.fn() },
    requestRender: vi.fn(),
  } as unknown as CanvasInteractionContext;
  expect(beginAppendStroke({ world: { x: 20, y: 20 }, context })).toBe(true);
});
