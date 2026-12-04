import { BadRequestException } from "@nestjs/common";
import { BoardObjectDTO } from "../../../modules/board/dto/BoardObjectDTO";

export function validateTextboxUpdate(
    data: Partial<BoardObjectDTO>
): void {
    if (data.strokeWidth !== undefined && (!Number.isFinite(data.strokeWidth) ||
        data.strokeWidth < 0 || data.strokeWidth > 50)) {
        throw new BadRequestException("Invalid textbox border width");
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
        "background",
        "stroke",
        "strokeWidth",
    ];

    for (const field of Object.keys(data)) {
        if (!allowedFields.includes(field)) {
            throw new BadRequestException(
                `Field '${field}' cannot be updated on a textbox`
            );
        }
    }
}
