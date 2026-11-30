import type { Point } from "../types/Object";
export type Stroke = {
  id: string

  type: "stroke"

  points: Point[]

  // Index of the first point of each additional disconnected line.
  breaks?: number[]

  continuousDraw?: boolean

  smoothing?: boolean

  stroke: string

  strokeWidth: number
}
