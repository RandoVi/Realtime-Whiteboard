import type { ObjectProperty } from "../properties/ObjectProperty"
import type { ObjectHandler } from "../registry/ObjectHandler"
import { createStroke } from './createStroke'
import { duplicateStroke } from "./duplicateStroke"
import { getStrokeBounds } from "./getStrokeBounds"
import { getStrokeMoveUpdates } from "./getStrokeMoveUpdates"
import { hitTestStroke } from "./hitTestStroke"
import { moveStroke } from './moveStroke'
import { renderStroke } from './renderStroke'
import type { Stroke } from "@common/shapes";
import { updateStrokePreview } from './updateStrokePreview'

const strokeProperties: ObjectProperty<Stroke>[] = [
    {
        key: "stroke",
        label: "Color",
        type: "color",
        section: "appearance",
        editable: true,
    },
    {
        key: "strokeWidth",
        label: "Width",
        type: "number",
        section: "appearance",
        min: 1,
        max: 20,
        editable: true,
    },
    {
        key: "continuousDraw",
        label: "Continuous",
        type: "boolean",
        section: "appearance",
        editable: true,
    },
    {
        key: "smoothing",
        label: "Smooth",
        type: "boolean",
        section: "appearance",
        editable: true,
    },
];



export const strokeHandler: ObjectHandler<Stroke> = {
    create: createStroke,
    move: moveStroke,
    render: renderStroke,
    hitTest: hitTestStroke,
    updatePreview: updateStrokePreview,
    duplicate: duplicateStroke,
    getBounds: getStrokeBounds,
    getMoveUpdates: getStrokeMoveUpdates,
    properties: strokeProperties,
}
