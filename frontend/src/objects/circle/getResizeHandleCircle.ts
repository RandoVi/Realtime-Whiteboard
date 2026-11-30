import type { Circle } from "@common/shapes"
import type { Point } from "@common/types"
import type { Camera } from "../../camera/Camera"
import { CORNER_RESIZE_HANDLES, type ResizeHandle } from "../../types/selection"
import { hitTestResizeHandles } from "../../interaction/selection/hitTestResizeHandles"
import { getCircleBounds } from "./getCircleBounds"

export function getResizeHandleCircle(
  object: Circle,
  point: Point,
  camera: Camera
): ResizeHandle | null {

  return hitTestResizeHandles(
    getCircleBounds(object),
    point,
    camera,
    CORNER_RESIZE_HANDLES,
  )
}
