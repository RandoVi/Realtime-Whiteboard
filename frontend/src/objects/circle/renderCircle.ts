import type { Camera } from "../../camera/Camera"
import type { Circle } from "@common/shapes"
import { fillAndStrokeInside } from '../fillAndStrokeInside'

export function renderCircle(
  context: CanvasRenderingContext2D,
  circle: Circle,
  camera: Camera
) {
  const screenX =
    circle.x * camera.scale + camera.offsetX

  const screenY =
    circle.y * camera.scale + camera.offsetY

  const radius =
    circle.radius * camera.scale

  context.save()

  context.translate(screenX, screenY)
  context.rotate(circle.rotation)

  context.beginPath()

  context.arc(
    0,
    0,
    radius,
    0,
    Math.PI * 2
  )

  fillAndStrokeInside(
    context,
    circle.fill,
    circle.stroke,
    circle.strokeWidth * camera.scale,
  )

  context.restore()
}
