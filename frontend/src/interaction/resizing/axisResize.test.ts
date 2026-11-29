import { expect, it, vi } from "vitest";
import type { Rectangle } from "@common/shapes";
import type { CanvasInteractionContext } from "../CanvasInteractionContext";
import { rotatePoint } from "../helpers/rotatePoint";
import { handleResizeMouseUp } from "./finishResize";
import { updateResize } from "./updateResize";

function makeContext(rotation = 0) {
  const rectangle: Rectangle = {
    id: "rectangle-1",
    type: "rectangle",
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    rotation,
    fill: "#ffffff",
    stroke: "#000000",
    strokeWidth: 2,
  };

  const context = {
    interactionRef: {
      current: {
        type: "resizing",
        objectId: rectangle.id,
        original: structuredClone(rectangle),
        preview: structuredClone(rectangle),
        handle: "sw",
        offset: { x: 0, y: 0 },
      },
    },
    document: { objectsRef: { current: [rectangle] } },
    presence: { send: vi.fn() },
    editor: { execute: vi.fn() },
    requestRender: vi.fn(),
  } as unknown as CanvasInteractionContext;

  return { rectangle, context };
}

it("locks Ctrl+Alt resizing to the first dominant local axis until released", () => {
  const { context } = makeContext();

  updateResize({
    world: { x: -30, y: 100 },
    context,
    constrain: true,
    axisOnly: true,
  });

  expect(context.interactionRef.current).toMatchObject({
    axisLock: "x",
    preview: { x: -30, y: 20, width: 140, height: 50 },
  });

  updateResize({
    world: { x: -40, y: 220 },
    context,
    constrain: true,
    axisOnly: true,
  });
  expect(context.interactionRef.current).toMatchObject({
    axisLock: "x",
    preview: { x: -40, y: 20, width: 150, height: 50 },
  });

  updateResize({
    world: { x: -40, y: 220 },
    context,
    constrain: false,
    axisOnly: false,
  });
  expect(context.interactionRef.current).toMatchObject({
    preview: { x: -40, y: 20, width: 150, height: 200 },
  });
  expect(context.interactionRef.current.type === "resizing" &&
    context.interactionRef.current.axisLock).toBeUndefined();
});

it("can lock height while keeping the original width and X anchor", () => {
  const { context } = makeContext();

  updateResize({
    world: { x: 5, y: 130 },
    context,
    constrain: true,
    axisOnly: true,
  });

  expect(context.interactionRef.current).toMatchObject({
    axisLock: "y",
    preview: { x: 10, y: 20, width: 100, height: 110 },
  });

  expect(handleResizeMouseUp({ context })).toBe(true);
  expect(context.editor.execute).toHaveBeenCalledWith({
    type: "updateBoardObject",
    boardObjectId: "rectangle-1",
    updates: expect.objectContaining({ x: 10, y: 20, width: 100, height: 110 }),
  });
});

it("chooses the axis in a rotated object's coordinates", () => {
  const { context } = makeContext(Math.PI / 2);
  const world = rotatePoint(
    { x: -30, y: 85 },
    { x: 60, y: 45 },
    Math.PI / 2,
  );

  updateResize({ world, context, constrain: true, axisOnly: true });

  expect(context.interactionRef.current).toMatchObject({
    axisLock: "x",
    preview: { x: -30, y: 20, width: 140, height: 50 },
  });
});
