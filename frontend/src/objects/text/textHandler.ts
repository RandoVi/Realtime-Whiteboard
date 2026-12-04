import type { CanvasText } from "@common/shapes/CanvasText";
import type { ObjectHandler } from "../registry/ObjectHandler";
import type { ObjectProperty } from "../properties/ObjectProperty";

import { createText } from "./createText";
import { duplicateText } from "./duplicateText";
import { getTextBounds } from "./getTextBounds";
import { getTextMoveUpdates } from "./getTextMoveUpdates";
import { hitTestText } from "./hitTestText";
import { moveText } from "./moveText";
import { renderText } from "./renderText";
import { updateTextPreview } from "./updateTextPreview";
import { getTextResizeUpdates } from "./getTextResizeUpdates";
import { getResizeHandleText } from "./getResizeHandleText";
import { resizeText } from "./resizeText";
import { normalizeText } from "./normalizeText";

const textProperties: ObjectProperty<CanvasText>[] = [
    {
        key: "x",
        label: "X",
        type: "number",
        section: "transform",
        editable: false,
    },
    {
        key: "y",
        label: "Y",
        type: "number",
        section: "transform",
        editable: false,
    },

    {
        key: "width",
        label: "Width",
        type: "number",
        section: "transform",
        min: 1,
        editable: false,
    },
    {
        key: "height",
        label: "Height",
        type: "number",
        section: "transform",
        min: 1,
        editable: false,
    },

];

export const textHandler: ObjectHandler<CanvasText> = {

    create: createText,

    move: moveText,

    resize: resizeText,

    render: renderText,

    hitTest: hitTestText,

    updatePreview: updateTextPreview,

    getBounds: getTextBounds,

    getResizeHandle: getResizeHandleText,

    getMoveUpdates: getTextMoveUpdates,

    getResizeUpdates: getTextResizeUpdates,

    duplicate: duplicateText,

    normalize: normalizeText,

    properties: textProperties,
}
