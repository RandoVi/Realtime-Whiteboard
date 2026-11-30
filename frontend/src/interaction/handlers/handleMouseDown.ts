import type { Point } from "@common/types";
import type { Tool } from "../../types/Tool";
import type { CanvasInteractionContext } from "../CanvasInteractionContext";

import { handleSelectMouseDown } from "./handleSelectMouseDown";
import { beginPan } from "../panning/beginPan";
import { beginDrawing } from "../drawing/beginDrawing";
import { beginLaser } from "../laser/beginLaser";
import { beginAppendStroke } from "../stroke/appendStroke";


type Args = {
    pointer: Point;
    world: Point;
    tool: Tool;
    canvas: HTMLCanvasElement;
    context: CanvasInteractionContext;
    multiSelect: boolean;
};


export function handleMouseDown({
    pointer,
    world,
    tool,
    canvas,
    context,
    multiSelect,
}: Args) {

    if ((tool === "select" || tool === "stroke") && !multiSelect &&
        beginAppendStroke({ world, context })) {
        return;
    }

    switch (tool) {

        case "select":
            handleSelectMouseDown({
                pointer,
                world,
                context,
                multiSelect,
            });
            break;


        case "pan":
            beginPan({
                pointer,
                context,
                canvas,
            });
            break;

        case "laser":
            beginLaser({
                world,
                context,
            });
            break;


        default:
            beginDrawing({
                tool,
                world,
                context,
            });
            break;
    }
}
