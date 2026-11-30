import type { CanvasText, Textbox } from "@common/shapes";
import type { Point } from "@common/types";
import type { ResizeHandle } from "../types/selection";
import { inverseRotatePoint } from "../interaction/helpers/rotatePoint";
import { getMinimumTextSize } from "./getMinimumTextSize";
import { alignRotatedResize } from "./alignRotatedResize";

type TextObject = CanvasText | Textbox;

export function resizeTextBoxLikeObject<T extends TextObject>(
    object: T,
    original: T,
    handle: ResizeHandle,
    point: Point,
    constrain: boolean,
) {
    const center = {
        x: original.x + original.width / 2,
        y: original.y + original.height / 2,
    };

    const local = inverseRotatePoint(
        point,
        center,
        original.rotation,
    );

    const right = original.x + original.width;
    const bottom = original.y + original.height;
    const west = handle === "nw" || handle === "sw" || handle === "w";
    const north = handle === "nw" || handle === "ne" || handle === "n";
    const horizontalOnly = handle === "w" || handle === "e";
    const verticalOnly = handle === "n" || handle === "s";

    const rawWidth =
        verticalOnly
            ? original.width
            : west
            ? right - local.x
            : local.x - original.x;

    const rawHeight =
        horizontalOnly
            ? original.height
            : north
            ? bottom - local.y
            : local.y - original.y;

    const minimumWidth = getMinimumTextSize(
        original,
        original.width,
    ).width;

    let width = Math.max(rawWidth, minimumWidth);

    if (horizontalOnly && !constrain &&
        getMinimumTextSize(original, width).height > original.height) {
        // A horizontal drag must not make the saved text wrap into a taller box.
        let low = Math.ceil(width);
        let high = Math.ceil(Math.max(width, original.width));

        if (getMinimumTextSize(original, high).height <= original.height) {
            while (low < high) {
                const middle = Math.floor((low + high) / 2);
                if (getMinimumTextSize(original, middle).height <= original.height) {
                    high = middle;
                } else {
                    low = middle + 1;
                }
            }
            width = Math.max(width, low);
        } else {
            width = Math.max(width, original.width);
        }
    }

    let height = horizontalOnly
        ? original.height
        : Math.max(rawHeight, getMinimumTextSize(original, width).height);

    if (constrain) {
        const side = horizontalOnly
            ? Math.max(width, getMinimumTextSize(original, width).height)
            : verticalOnly
                ? Math.max(height, minimumWidth)
                : Math.max(width, height);
        width = side;
        height = side;
    }

    object.width = width;
    object.height = height;

    object.x = verticalOnly && constrain
        ? original.x + (original.width - width) / 2
        : west
            ? right - width
            : original.x;

    object.y = horizontalOnly && constrain
        ? original.y + (original.height - height) / 2
        : north
            ? bottom - height
            : original.y;

    alignRotatedResize(object, original);
}
