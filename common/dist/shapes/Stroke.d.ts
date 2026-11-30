import type { Point } from "../types/Object";
export type Stroke = {
    id: string;
    type: "stroke";
    points: Point[];
    breaks?: number[];
    continuousDraw?: boolean;
    smoothing?: boolean;
    stroke: string;
    strokeWidth: number;
};
//# sourceMappingURL=Stroke.d.ts.map