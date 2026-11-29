import type { Rectangle } from "@common/shapes"
import type { Point } from "@common/types"

export function hitTestRectangle(
    point: Point,
    rectangle: Rectangle
): boolean {

    const centerX =
        rectangle.x +
        rectangle.width / 2;

    const centerY =
        rectangle.y +
        rectangle.height / 2;

    const dx =
        point.x - centerX;

    const dy =
        point.y - centerY;

    const cos =
        Math.cos(-rectangle.rotation);

    const sin =
        Math.sin(-rectangle.rotation);

    const localX =
        dx * cos -
        dy * sin;

    const localY =
        dx * sin +
        dy * cos;

    return (
        Math.abs(localX) <= Math.abs(rectangle.width) / 2 &&
        Math.abs(localY) <= Math.abs(rectangle.height) / 2
    );
}
