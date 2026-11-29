/** Draw a closed shape's outline entirely inside its path. */
export function fillAndStrokeInside(
  context: CanvasRenderingContext2D,
  fill: string,
  stroke: string,
  strokeWidth: number,
) {
  context.fillStyle = fill;
  context.fill();

  if (strokeWidth <= 0) {
    return;
  }

  context.save();
  context.clip();
  context.strokeStyle = stroke;
  context.lineWidth = strokeWidth * 2;
  context.stroke();
  context.restore();
}
