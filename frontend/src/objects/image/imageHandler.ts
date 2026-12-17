import type { BoardImage, Rectangle } from '@common/shapes';
import type { ObjectHandler } from '../registry/ObjectHandler';
import { hitTestRectangle } from '../rectangle/hitTestRectangle';
import { getRectangleBounds } from '../rectangle/getRectangleBounds';
import { getResizeHandleRectangle } from '../rectangle/getResizeHandleRectangle';
import { resizeRectangle } from '../rectangle/resizeRectangle';
import { normalizeRectangle } from '../rectangle/normalizeRectangle';
import { inverseRotatePoint } from '../../interaction/helpers/rotatePoint';
import { alignRotatedResize } from '../alignRotatedResize';

const cache = new Map<string, HTMLImageElement>();
let redraw: (() => void) | undefined;
export function onBoardImageLoaded(callback: () => void) { redraw = callback; }

export const imageHandler: ObjectHandler<BoardImage> = {
  create: point => ({ id: crypto.randomUUID(), type: 'image', x: point.x, y: point.y,
    width: 1, height: 1, rotation: 0, url: '', publicId: '' }),
  move: (object, original, dx, dy) => { object.x = original.x + dx; object.y = original.y + dy; },
  resize: (object, original, handle, point) => {
    if (!['nw', 'ne', 'sw', 'se'].includes(handle)) {
      resizeRectangle(object as unknown as Rectangle, original as unknown as Rectangle, handle, point, false);
      return;
    }
    const center = { x: original.x + original.width / 2, y: original.y + original.height / 2 };
    const local = inverseRotatePoint(point, center, original.rotation);
    const east = handle === 'ne' || handle === 'se';
    const south = handle === 'sw' || handle === 'se';
    const anchorX = east ? original.x : original.x + original.width;
    const anchorY = south ? original.y : original.y + original.height;
    const horizontal = (east ? local.x - anchorX : anchorX - local.x) / original.width;
    const vertical = (south ? local.y - anchorY : anchorY - local.y) / original.height;
    const scale = Math.max(0.01, horizontal, vertical);
    object.width = original.width * scale;
    object.height = original.height * scale;
    object.x = east ? anchorX : anchorX - object.width;
    object.y = south ? anchorY : anchorY - object.height;
    alignRotatedResize(object, original);
  },
  render: (context, object, camera) => {
    let image = cache.get(object.url);
    if (!image) {
      image = new Image();
      image.onload = () => redraw?.();
      image.src = object.url;
      cache.set(object.url, image);
    }
    if (!image.complete || !image.naturalWidth) return;
    const x = object.x * camera.scale + camera.offsetX;
    const y = object.y * camera.scale + camera.offsetY;
    const width = object.width * camera.scale;
    const height = object.height * camera.scale;
    context.save();
    context.translate(x + width / 2, y + height / 2);
    context.rotate(object.rotation);
    context.drawImage(image, -width / 2, -height / 2, width, height);
    context.restore();
  },
  hitTest: (point, object) => hitTestRectangle(point, object as unknown as Rectangle),
  getBounds: object => getRectangleBounds(object as unknown as Rectangle),
  getResizeHandle: (object, point, camera) => getResizeHandleRectangle(object as unknown as Rectangle, point, camera),
  getMoveUpdates: object => ({ x: object.x, y: object.y, rotation: object.rotation }),
  getResizeUpdates: object => ({ x: object.x, y: object.y, width: object.width,
    height: object.height, rotation: object.rotation }),
  normalize: object => normalizeRectangle(object as unknown as Rectangle) as unknown as BoardImage,
  duplicate: object => ({ ...object, id: crypto.randomUUID(), x: object.x + 20, y: object.y + 20 }),
  resizeHandles: ['nw', 'ne', 'sw', 'se'],
};
