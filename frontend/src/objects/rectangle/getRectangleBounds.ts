import type { Rectangle } from "@common/shapes"
import type { SelectionBounds } from "../../interaction/selection/getSelectionBounds"

export function getRectangleBounds(
    object: Rectangle
): SelectionBounds {

    const left = Math.min(object.x, object.x + object.width);
    const top = Math.min(object.y, object.y + object.height);
    const width = Math.abs(object.width);
    const height = Math.abs(object.height);

    return {
        left,
        top,
        right: left + width,
        bottom: top + height,
        width,
        height,

        center: {
            x:
                object.x +
                object.width / 2,

            y:
                object.y +
                object.height / 2,
        },

        rotation: object.rotation,
    };
}

