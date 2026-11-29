import { expect, it } from "vitest";
import type { Rectangle } from "@common/shapes";
import type { Interaction } from "../../interaction/Interaction";
import { getInspectedObject } from "./getInspectedObject";

const saved: Rectangle = {
  id: "rectangle-1",
  type: "rectangle",
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  rotation: 0,
  fill: "#ffffff",
  stroke: "#000000",
  strokeWidth: 2,
};

it("reads live move, resize, and rotation previews before they are committed", () => {
  const moved = { ...saved, x: 25, y: 30 };
  const resized = { ...saved, width: 150, height: 75 };
  const rotated = { ...saved, rotation: Math.PI / 2 };

  const moving: Interaction = {
    type: "moving",
    start: { x: 0, y: 0 },
    original: [saved],
    preview: [moved],
    objectIds: [saved.id],
    moved: true,
  };
  const resizing: Interaction = {
    type: "resizing",
    objectId: saved.id,
    original: saved,
    preview: resized,
    handle: "se",
    offset: { x: 0, y: 0 },
  };
  const rotating: Interaction = {
    type: "rotating",
    objectId: saved.id,
    original: saved,
    preview: rotated,
  };

  expect(getInspectedObject([saved], saved.id, moving)).toBe(moved);
  expect(getInspectedObject([saved], saved.id, resizing)).toBe(resized);
  expect(getInspectedObject([saved], saved.id, rotating)).toBe(rotated);
  expect(saved).toMatchObject({ x: 0, y: 0, width: 100, height: 50, rotation: 0 });
});

it("returns the saved object when no matching preview is active", () => {
  expect(getInspectedObject([saved], saved.id, { type: "idle" })).toBe(saved);
  expect(getInspectedObject([saved], null, { type: "idle" })).toBeUndefined();
  expect(getInspectedObject([saved], "missing", { type: "idle" })).toBeUndefined();
});
