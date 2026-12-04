import { BadRequestException } from "@nestjs/common";
import { BoardObjectDTO } from "../../../modules/board/dto/BoardObjectDTO";
import { validateTextRuns } from "./validateTextRuns";

export function validateTextUpdate(
    data: Partial<BoardObjectDTO>
): void {
    validateTextRuns(data.runs, data.text?.length);
    if (data.fontStyle !== undefined && data.fontStyle !== "normal" && data.fontStyle !== "italic") {
        throw new BadRequestException("Invalid text style");
    }
    if (data.textDecoration !== undefined && data.textDecoration !== "none" && data.textDecoration !== "underline") {
        throw new BadRequestException("Invalid text decoration");
    }
    if (data.strokeWidth !== undefined && (!Number.isFinite(data.strokeWidth) ||
        data.strokeWidth < 0 || data.strokeWidth > 50)) {
        throw new BadRequestException("Invalid text border width");
    }
    const allowedFields = [
        "id",
        "x",
        "y",
        "width",
        "height",
        "rotation",
        "fill",
        "text",
        "fontSize",
        "fontFamily",
        "fontWeight",
        "fontStyle",
        "textDecoration",
        "textAlign",
        "runs",
        "background",
        "stroke",
        "strokeWidth",
    ];

    for (const field of Object.keys(data)) {
        if (!allowedFields.includes(field)) {
            throw new BadRequestException(
                `Field '${field}' cannot be updated on a text object`
            );
        }
    }
}
