import type { Camera } from "../../camera/Camera";
import type { Stroke } from "@common/shapes";
import { getStrokeDisplayPoints } from "./getStrokeDisplayPoints";
export function renderStroke(
    context: CanvasRenderingContext2D,
    stroke: Stroke,
    camera: Camera,
) {
    const points = getStrokeDisplayPoints(stroke);
    if (points.length === 0) {
        return;
    }

    context.beginPath();

    context.strokeStyle = stroke.stroke;
    context.lineWidth = stroke.strokeWidth;
    context.lineCap = "round";
    context.lineJoin = "round";

    const first = points[0];

    context.moveTo(
        first.x * camera.scale + camera.offsetX,
        first.y * camera.scale + camera.offsetY,
    );

    const breaks = new Set(stroke.breaks ?? []);
    const singlePoints = [];
    let segmentStart = 0;
    for (let i = 1; i < points.length; i++) {
        const point = points[i];
        const x = point.x * camera.scale + camera.offsetX;
        const y = point.y * camera.scale + camera.offsetY;
        if (breaks.has(i)) {
            if (i - segmentStart === 1) singlePoints.push(points[segmentStart]);
            segmentStart = i;
            context.moveTo(x, y);
        } else {
            context.lineTo(x, y);
        }
    }

    if (points.length - segmentStart === 1) {
        singlePoints.push(points[segmentStart]);
    }

    context.stroke();

    context.fillStyle = stroke.stroke;
    for (const point of singlePoints) {
        context.beginPath();
        context.arc(
            point.x * camera.scale + camera.offsetX,
            point.y * camera.scale + camera.offsetY,
            stroke.strokeWidth / 2,
            0,
            Math.PI * 2,
        );
        context.fill();
    }
}
