import { BadRequestException } from "@nestjs/common";
import { BoardObjectDTO } from "../../../modules/board/dto/BoardObjectDTO";
import { BoardObject } from "../../../modules/board/schemas/BoardObjectSchema";
import { validateTextRuns } from "./validateTextRuns";

export function validateText(data: BoardObjectDTO): BoardObject {
    if (data.type !== "text") {
        throw new BadRequestException("Object is not text");
    }

    if (
        data.x === undefined ||
        data.y === undefined ||
        data.width === undefined ||
        data.height === undefined ||
        data.rotation === undefined ||
        data.fill === undefined ||
        data.text === undefined ||
        data.fontSize === undefined ||
        data.fontFamily === undefined ||
        data.fontWeight === undefined
    ) {
        throw new BadRequestException(
            "Invalid text: missing required fields"
        );
    }

    validateTextRuns(data.runs, data.text.length);
    if (data.fontStyle !== undefined && data.fontStyle !== "normal" && data.fontStyle !== "italic") {
        throw new BadRequestException("Invalid text style");
    }
    if (data.textDecoration !== undefined && data.textDecoration !== "none" && data.textDecoration !== "underline") {
        throw new BadRequestException("Invalid text decoration");
    }
    if ((data.stroke === undefined) !== (data.strokeWidth === undefined) ||
        (data.strokeWidth !== undefined && (!Number.isFinite(data.strokeWidth) ||
            data.strokeWidth < 0 || data.strokeWidth > 50))) {
        throw new BadRequestException("Invalid text border");
    }

    return {
        id: data.id,
        type: "text",
        x: data.x,
        y: data.y,
        width: data.width,
        height: data.height,
        rotation: data.rotation,
        fill: data.fill,
        text: data.text,
        fontSize: data.fontSize,
        fontFamily: data.fontFamily,
        fontWeight: data.fontWeight,
        ...(data.fontStyle ? { fontStyle: data.fontStyle } : {}),
        ...(data.textDecoration ? { textDecoration: data.textDecoration } : {}),
        ...(data.textAlign ? { textAlign: data.textAlign } : {}),
        ...(data.runs ? { runs: data.runs } : {}),
        ...(data.background ? { background: data.background } : {}),
        ...(data.stroke !== undefined ? { stroke: data.stroke } : {}),
        ...(data.strokeWidth !== undefined ? { strokeWidth: data.strokeWidth } : {}),
    };
}
