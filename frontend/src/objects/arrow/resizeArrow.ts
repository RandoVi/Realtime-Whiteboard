import type { ResizeHandle } from "../../types/selection"
import type { Arrow } from "@common/shapes"
import type { Point } from "@common/types"
import { inverseRotatePoint } from "../../interaction/helpers/rotatePoint"
import { constrainResize } from "../constrainResize"
import { alignRotatedResize } from "../alignRotatedResize"

export function resizeArrow(
    arrow: Arrow,
    original: Arrow,
    handle: ResizeHandle,
    point: Point,
    constrain: boolean
) {
    const center = {
        x: original.x + original.width / 2,
        y: original.y + original.height / 2,
    }

    const localPoint = inverseRotatePoint(
        point,
        center,
        original.rotation,
    )

    arrow.x = original.x
    arrow.y = original.y
    arrow.width = original.width
    arrow.height = original.height



    switch (handle) {

        case "w":
            arrow.x = localPoint.x
            arrow.width = original.x + original.width - localPoint.x
            break

        case "e":
            arrow.width = localPoint.x - original.x
            break

        case "n":
            arrow.y = localPoint.y
            arrow.height = original.y + original.height - localPoint.y
            break

        case "s":
            arrow.height = localPoint.y - original.y
            break

        case "se":
            arrow.width =
                localPoint.x - original.x

            arrow.height =
                localPoint.y - original.y

            break

        case "sw":
            arrow.x =
                localPoint.x

            arrow.width =
                original.x +
                original.width -
                localPoint.x

            arrow.height =
                localPoint.y -
                original.y

            break

        case "ne":
            arrow.y =
                localPoint.y

            arrow.width =
                localPoint.x -
                original.x

            arrow.height =
                original.y +
                original.height -
                localPoint.y

            break

        case "nw":
            arrow.x =
                localPoint.x

            arrow.y =
                localPoint.y

            arrow.width =
                original.x +
                original.width -
                localPoint.x

            arrow.height =
                original.y +
                original.height -
                localPoint.y

            break
    }

    if (constrain) {
        constrainResize(
            arrow,
            original,
            handle,
        )
    }

    alignRotatedResize(arrow, original)
}
