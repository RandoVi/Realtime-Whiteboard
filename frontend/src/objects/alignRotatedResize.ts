import { rotatePoint } from '../interaction/helpers/rotatePoint';

type RotatedBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
};

/** Keep the resized box in the original object's rotated coordinate frame. */
export function alignRotatedResize(preview: RotatedBox, original: RotatedBox) {
  if (original.rotation === 0) {
    return;
  }

  const originalCenter = {
    x: original.x + original.width / 2,
    y: original.y + original.height / 2,
  };
  const localCenter = {
    x: preview.x + preview.width / 2,
    y: preview.y + preview.height / 2,
  };
  const worldCenter = rotatePoint(localCenter, originalCenter, original.rotation);

  preview.x += worldCenter.x - localCenter.x;
  preview.y += worldCenter.y - localCenter.y;
}
