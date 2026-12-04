import { BadRequestException } from "@nestjs/common";
import type { BoardObjectDTO } from "../../../modules/board/dto/BoardObjectDTO";

export function validateTextRuns(runs: BoardObjectDTO["runs"], textLength?: number): void {
    if (runs === undefined) return;
    if (!Array.isArray(runs) || runs.length > 256) throw new BadRequestException("Invalid text styles");
    let previousEnd = 0;
    for (const run of runs) {
        if (!run || typeof run !== "object" || !Number.isInteger(run.start) ||
            !Number.isInteger(run.end) || run.start < previousEnd || run.end <= run.start ||
            run.end > (textLength ?? 10_000) ||
            Object.keys(run).some(key => !["start", "end", "fill", "fontFamily", "fontSize", "fontWeight", "fontStyle", "textDecoration"].includes(key)) ||
            (run.fill !== undefined && (typeof run.fill !== "string" || !/^#[0-9a-f]{6}$/i.test(run.fill))) ||
            (run.fontFamily !== undefined && (typeof run.fontFamily !== "string" ||
                run.fontFamily.length > 80 || !run.fontFamily.trim())) ||
            (run.fontSize !== undefined && (typeof run.fontSize !== "number" ||
                !Number.isFinite(run.fontSize) || run.fontSize < 1 || run.fontSize > 256)) ||
            (run.fontWeight !== undefined && (typeof run.fontWeight !== "number" ||
                !Number.isFinite(run.fontWeight) || run.fontWeight < 100 || run.fontWeight > 900)) ||
            (run.fontStyle !== undefined && run.fontStyle !== "normal" && run.fontStyle !== "italic") ||
            (run.textDecoration !== undefined && run.textDecoration !== "none" && run.textDecoration !== "underline")) {
            throw new BadRequestException("Invalid text styles");
        }
        previousEnd = run.end;
    }
}
