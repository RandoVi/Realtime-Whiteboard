import type { Triangle } from "@common/shapes";
import type { Point } from "@common/types";
import type { ResizeHandle } from "../../types/selection";
import { inverseRotatePoint } from "../../interaction/helpers/rotatePoint";
import { constrainResize } from "../constrainResize";
import { alignRotatedResize } from "../alignRotatedResize";

export function resizeTriangle(
    triangle: Triangle,
    original: Triangle,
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

    triangle.x = original.x
    triangle.y = original.y
    triangle.width = original.width
    triangle.height = original.height



    switch (handle) {

        case "w":
            triangle.x = localPoint.x
            triangle.width = original.x + original.width - localPoint.x
            break

        case "e":
            triangle.width = localPoint.x - original.x
            break

        case "n":
            triangle.y = localPoint.y
            triangle.height = original.y + original.height - localPoint.y
            break

        case "s":
            triangle.height = localPoint.y - original.y
            break

        case "se":
            triangle.width =
                localPoint.x - original.x

            triangle.height =
                localPoint.y - original.y

            break

        case "sw":
            triangle.x =
                localPoint.x

            triangle.width =
                original.x + original.width - localPoint.x

            triangle.height =
                localPoint.y - original.y

            break

        case "ne":
            triangle.y =
                localPoint.y

            triangle.width =
                localPoint.x - original.x

            triangle.height =
                original.y + original.height - localPoint.y

            break

        case "nw":
            triangle.x =
                localPoint.x

            triangle.y =
                localPoint.y

            triangle.width =
                original.x + original.width - localPoint.x

            triangle.height =
                original.y + original.height - localPoint.y

            break
    }

    if (constrain) {
        constrainResize(
            triangle,
            original,
            handle,
        )
    }

    alignRotatedResize(triangle, original)
}

