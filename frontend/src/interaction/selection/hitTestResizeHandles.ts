import type { Camera } from "../../camera/Camera";
import type { Point } from "@common/types";
import { BOX_RESIZE_HANDLES, type ResizeHandle } from "../../types/selection";

import { getResizeHandles } from "./getResizeHandles";
import { hitTestHandle } from "../../objects/hitTestHandle";
import type { SelectionBounds } from "./getSelectionBounds";

const EDGE_TOLERANCE = 8;
const SELECTION_PADDING = 2;

export function hitTestResizeHandles(
    bounds: SelectionBounds,
    pointer: Point,
    camera: Camera,
    handleTypes: ResizeHandle[] = BOX_RESIZE_HANDLES,
): ResizeHandle | null {

    const handles =
        getResizeHandles(
            bounds,
            camera,
            handleTypes,
        );

    const handle = hitTestHandle(
        pointer,
        handles,
    );

    if (handle) {
        return handle;
    }

    const centerX = bounds.center.x * camera.scale + camera.offsetX;
    const centerY = bounds.center.y * camera.scale + camera.offsetY;
    const dx = pointer.x - centerX;
    const dy = pointer.y - centerY;
    const rotation = bounds.rotation ?? 0;
    const localX = dx * Math.cos(rotation) + dy * Math.sin(rotation);
    const localY = -dx * Math.sin(rotation) + dy * Math.cos(rotation);
    const halfWidth = bounds.width * camera.scale / 2;
    const halfHeight = bounds.height * camera.scale / 2;

    if (Math.abs(localY) <= halfHeight + SELECTION_PADDING) {
        if (
            handleTypes.includes('w') &&
            Math.abs(localX + halfWidth + SELECTION_PADDING) <= EDGE_TOLERANCE
        ) {
            return 'w';
        }
        if (
            handleTypes.includes('e') &&
            Math.abs(localX - halfWidth - SELECTION_PADDING) <= EDGE_TOLERANCE
        ) {
            return 'e';
        }
    }

    if (Math.abs(localX) <= halfWidth + SELECTION_PADDING) {
        if (
            handleTypes.includes('n') &&
            Math.abs(localY + halfHeight + SELECTION_PADDING) <= EDGE_TOLERANCE
        ) {
            return 'n';
        }
        if (
            handleTypes.includes('s') &&
            Math.abs(localY - halfHeight - SELECTION_PADDING) <= EDGE_TOLERANCE
        ) {
            return 's';
        }
    }

    return null;
}
