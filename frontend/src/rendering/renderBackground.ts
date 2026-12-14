import { DEFAULT_BACKGROUND_COLOR as DEFAULT_CANVAS_BACKGROUND_COLOR } from "../objects/defaults"

export type BoardBackgroundMode = "white" | "dark" | "twinOcean" | "twinViolet" | "twinAmber"
export type TwinBackgroundMode = Extract<BoardBackgroundMode, `twin${string}`>

type BackgroundInfo = { canvas: string; grid: string; label: string }

export const BOARD_BACKGROUND_COLORS: Record<BoardBackgroundMode, BackgroundInfo> = {
  white: { canvas: DEFAULT_CANVAS_BACKGROUND_COLOR, grid: "#afafaf", label: "White" },
  dark: { canvas: "#374151", grid: "#6b7280", label: "Dark" },
  twinOcean: { canvas: "#374151", grid: "#6b7280", label: "Twin Ocean" },
  twinViolet: { canvas: "#374151", grid: "#6b7280", label: "Twin Violet" },
  twinAmber: { canvas: "#374151", grid: "#6b7280", label: "Twin Amber" },
}

// Twin gradient modes are temporarily unavailable in the background picker.
export const BACKGROUND_MODES: BoardBackgroundMode[] = ["white", "dark"]

const TWIN_COLORS: Record<TwinBackgroundMode, readonly [string, string, string, string, string, string]> = {
  twinOcean: ["rgb(54 160 230 / 95%)", "rgb(34 124 199 / 83%)", "rgb(29 102 185 / 78%)", "rgb(24 72 142 / 65%)", "rgb(83 180 232 / 70%)", "rgb(17 47 98 / 55%)"],
  twinViolet: ["rgb(198 119 255 / 95%)", "rgb(158 81 224 / 83%)", "rgb(143 69 210 / 78%)", "rgb(103 47 161 / 65%)", "rgb(222 143 255 / 70%)", "rgb(68 34 113 / 55%)"],
  twinAmber: ["rgb(255 194 83 / 95%)", "rgb(236 143 50 / 83%)", "rgb(222 116 38 / 78%)", "rgb(161 79 31 / 65%)", "rgb(255 218 112 / 70%)", "rgb(115 58 22 / 55%)"],
}

export function isTwinBackground(mode: BoardBackgroundMode): mode is TwinBackgroundMode {
  return mode === "twinOcean" || mode === "twinViolet" || mode === "twinAmber"
}

export function backgroundThumbnail(mode: BoardBackgroundMode): string | undefined {
  if (!isTwinBackground(mode)) return undefined
  const [core, inner, lobe, lobeEdge, accent, outer] = TWIN_COLORS[mode]
  return [
    `radial-gradient(ellipse 42% 52% at 27% 38%, ${core} 0%, ${inner} 42%, transparent 100%)`,
    `radial-gradient(ellipse 43% 54% at 72% 61%, ${lobe} 0%, ${lobeEdge} 47%, transparent 100%)`,
    `radial-gradient(ellipse 34% 43% at 66% 31%, ${accent} 0%, ${outer} 48%, transparent 100%)`,
    "linear-gradient(rgb(25 33 45 / 78%), rgb(25 33 45 / 78%))",
  ].join(", ")
}

type Viewport = { width: number; height: number }
type LightShape = { x: number; y: number; width: number; height: number; angle: number }
type MovingLight = { from: LightShape; to: LightShape; current: LightShape; elapsed: number; duration: number }

function targetShape(index: number): LightShape {
  return {
    x: (index === 0 ? 0.2 : 0.58) + Math.random() * 0.22,
    y: 0.28 + Math.random() * 0.44,
    width: 0.84 + Math.random() * 0.34,
    height: 0.82 + Math.random() * 0.36,
    angle: (Math.random() - 0.5) * 0.9,
  }
}

function interpolate(a: LightShape, b: LightShape, t: number): LightShape {
  const mix = (start: number, end: number) => start + (end - start) * t
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), width: mix(a.width, b.width), height: mix(a.height, b.height), angle: mix(a.angle, b.angle) }
}

export class TwinLightAnimation {
  private lights: MovingLight[] = [0, 1].map(index => {
    const shape = targetShape(index)
    return { from: shape, to: targetShape(index), current: shape, elapsed: 0, duration: 7 + Math.random() * 5 }
  })
  private lastTime: number | null = null
  private noise: HTMLCanvasElement | null = null

  pause() { this.lastTime = null }

  private advance(time: number) {
    const delta = this.lastTime === null ? 0 : Math.min((time - this.lastTime) / 1000, 0.05)
    this.lastTime = time
    this.lights.forEach((light, index) => {
      light.elapsed += delta
      if (light.elapsed >= light.duration) {
        light.from = light.current
        light.to = targetShape(index)
        light.elapsed = 0
        light.duration = 7 + Math.random() * 5
      }
      const t = light.elapsed / light.duration
      light.current = interpolate(light.from, light.to, t * t * (3 - 2 * t))
    })
  }

  private noisePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    if (!this.noise) {
      const tile = document.createElement("canvas")
      tile.width = tile.height = 128
      const tileContext = tile.getContext("2d")
      if (!tileContext) return null
      const pixels = tileContext.createImageData(128, 128)
      const grainSize = 2
      for (let y = 0; y < tile.height; y += grainSize) {
        for (let x = 0; x < tile.width; x += grainSize) {
          // Box-Muller produces a normally distributed grayscale value per grain.
          const gaussian = Math.sqrt(-2 * Math.log(Math.max(Math.random(), 1e-8))) * Math.cos(2 * Math.PI * Math.random())
          const gray = Math.max(0, Math.min(255, Math.round(128 + gaussian * 35)))
          for (let dy = 0; dy < grainSize; dy++) {
            for (let dx = 0; dx < grainSize; dx++) {
              const i = ((y + dy) * tile.width + x + dx) * 4
              pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = gray
              pixels.data[i + 3] = 45
            }
          }
        }
      }
      tileContext.putImageData(pixels, 0, 0)
      this.noise = tile
    }
    return ctx.createPattern(this.noise, "repeat")
  }

  draw(ctx: CanvasRenderingContext2D, viewport: Viewport, mode: TwinBackgroundMode, time: number) {
    this.advance(time)
    const { width, height } = viewport
    const colors = TWIN_COLORS[mode]
    const size = Math.min(width, height)
    // Each light uses half of the 0.44 × 0.58 single-light radii.
    const radiusX = size * 0.22
    const radiusY = size * 0.29

    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, width, height)
    ctx.clip()
    ctx.fillStyle = "rgb(25 33 45 / 78%)"
    ctx.fillRect(0, 0, width, height)

    this.lights.forEach(({ current }, index) => {
      const direction = index === 0 ? 1 : -1
      const ellipses = [
        { dx: 0, dy: 0, rx: 1, ry: 1.02, first: colors[0], second: colors[1] },
        { dx: direction * 0.36, dy: -0.18, rx: 0.88, ry: 0.8, first: colors[2], second: colors[3] },
        { dx: -direction * 0.33, dy: 0.28, rx: 0.72, ry: 0.7, first: colors[4], second: colors[5] },
      ]
      for (const ellipse of ellipses) {
        ctx.save()
        ctx.translate(current.x * width + ellipse.dx * radiusX, current.y * height + ellipse.dy * radiusY)
        ctx.rotate(current.angle)
        ctx.scale(radiusX * current.width * ellipse.rx, radiusY * current.height * ellipse.ry)
        const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
        gradient.addColorStop(0, ellipse.first)
        gradient.addColorStop(0.45, ellipse.second)
        gradient.addColorStop(1, "rgb(0 0 0 / 0%)")
        ctx.fillStyle = gradient
        ctx.beginPath()
        ctx.arc(0, 0, 1, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      }
    })

    const pattern = this.noisePattern(ctx)
    if (pattern) {
      ctx.globalCompositeOperation = "overlay"
      ctx.fillStyle = pattern
      ctx.fillRect(0, 0, width, height)
    }
    ctx.restore()
  }
}

export function renderBackground(
  ctx: CanvasRenderingContext2D,
  viewport: Viewport,
  mode: BoardBackgroundMode = "white",
  animation?: TwinLightAnimation,
  time = 0,
) {
  const { width, height } = viewport
  ctx.fillStyle = BOARD_BACKGROUND_COLORS[mode].canvas
  ctx.fillRect(0, 0, width, height)
  if (isTwinBackground(mode)) animation?.draw(ctx, viewport, mode, time)
}
