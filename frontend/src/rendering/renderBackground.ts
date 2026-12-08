import { DEFAULT_BACKGROUND_COLOR as DEFAULT_CANVAS_BACKGROUND_COLOR } from "../objects/defaults"

export type BoardBackgroundMode = "white" | "dark"

export const BOARD_BACKGROUND_COLORS: Record<BoardBackgroundMode, { canvas: string; grid: string }> = {
  white: { canvas: DEFAULT_CANVAS_BACKGROUND_COLOR, grid: "#afafaf" },
  dark: { canvas: "#374151", grid: "#6b7280" },
}


type Viewport = {
  width: number
  height: number
}

export function renderBackground(
  ctx: CanvasRenderingContext2D,
  viewport: Viewport,
  mode: BoardBackgroundMode = "white",
) {
  const { width, height } = viewport

  ctx.fillStyle = BOARD_BACKGROUND_COLORS[mode].canvas
  ctx.fillRect(0, 0, width, height)
}
