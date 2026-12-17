/** Fit the original image into most of the uploader's visible canvas. */
export function placeUploadedImage(
  sourceWidth: number,
  sourceHeight: number,
  centerX: number,
  centerY: number,
  viewportWidth?: number,
  viewportHeight?: number,
  zoom?: number,
) {
  const viewWidth = Number.isFinite(viewportWidth) ? Math.min(3840, Math.max(320, viewportWidth!)) : 1200;
  const viewHeight = Number.isFinite(viewportHeight) ? Math.min(2160, Math.max(240, viewportHeight!)) : 800;
  const cameraZoom = Number.isFinite(zoom) ? Math.min(10, Math.max(0.02, zoom!)) : 1;
  const fit = Math.min(
    1,
    viewWidth * 0.8 / sourceWidth,
    viewHeight * 0.75 / sourceHeight,
    10000 * cameraZoom / sourceWidth,
    10000 * cameraZoom / sourceHeight,
  );
  const width = sourceWidth * fit / cameraZoom;
  const height = sourceHeight * fit / cameraZoom;
  return { x: centerX - width / 2, y: centerY - height / 2, width, height };
}
