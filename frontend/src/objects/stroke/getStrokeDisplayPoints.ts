import type { Stroke } from "@common/shapes";
import type { Point } from "@common/types";

// Adjust smoothness here: 0 leaves points unchanged; larger values smooth more.
// 0.5 uses 50% of each neighboring point and 0% of the current point.
// At 0.5 the current point has no weight; values above 0.5 can overshoot.
const SMOOTHING_NEIGHBOR_WEIGHT = 0.5;

// A three-point filter removes small hand jitter without moving segment ends.
export function getStrokeDisplayPoints(stroke: Stroke): Point[] {
  if (!stroke.smoothing) return stroke.points;

  const breaks = new Set(stroke.breaks ?? []);
  return stroke.points.map((point, index, points) => {
    if (index === 0 || index === points.length - 1 ||
        breaks.has(index) || breaks.has(index + 1)) {
      return point;
    }

    const before = points[index - 1];
    const after = points[index + 1];
    const currentWeight = 1 - 2 * SMOOTHING_NEIGHBOR_WEIGHT;
    return {
      x: before.x * SMOOTHING_NEIGHBOR_WEIGHT + point.x * currentWeight + after.x * SMOOTHING_NEIGHBOR_WEIGHT,
      y: before.y * SMOOTHING_NEIGHBOR_WEIGHT + point.y * currentWeight + after.y * SMOOTHING_NEIGHBOR_WEIGHT,
    };
  });
}
