import { expect, it } from "vitest";
import type { Stroke } from "@common/shapes";
import { getStrokeDisplayPoints } from "./getStrokeDisplayPoints";

it("softens interior jitter while preserving endpoints and disconnected lines", () => {
  const stroke: Stroke = {
    id: "stroke-1", type: "stroke", stroke: "#000000", strokeWidth: 2,
    smoothing: true,
    points: [
      { x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 },
      { x: 100, y: 0 }, { x: 110, y: -10 }, { x: 120, y: 0 },
    ],
    breaks: [3],
  };
  const display = getStrokeDisplayPoints(stroke);
  expect(display[0]).toEqual(stroke.points[0]);
  expect(display[2]).toEqual(stroke.points[2]);
  expect(display[3]).toEqual(stroke.points[3]);
  expect(display[5]).toEqual(stroke.points[5]);
  expect(display[1].y).toBeLessThan(10);
  expect(display[4].y).toBeGreaterThan(-10);
  expect(getStrokeDisplayPoints({ ...stroke, smoothing: false })).toBe(stroke.points);
});
