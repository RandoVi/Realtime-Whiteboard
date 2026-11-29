import { describe, expect, it, vi } from 'vitest';
import type { Arrow, Circle, Rectangle, Triangle } from '@common/shapes';
import type { Camera } from '../camera/Camera';
import { getArrowBounds } from './arrow/getArrowBounds';
import { hitTestArrow } from './arrow/hitTestArrow';
import { renderArrow } from './arrow/renderArrow';
import { getCircleBounds } from './circle/getCircleBounds';
import { hitTestCircle } from './circle/hitTestCircle';
import { renderCircle } from './circle/renderCircle';
import { getRectangleBounds } from './rectangle/getRectangleBounds';
import { hitTestRectangle } from './rectangle/hitTestRectangle';
import { renderRectangle } from './rectangle/renderRectangle';
import { getTriangleBounds } from './triangle/getTriangleBounds';
import { renderTriangle } from './triangle/renderTriangle';

const rectangle: Rectangle = {
  id: 'rectangle', type: 'rectangle', x: 0, y: 0,
  width: 100, height: 60, rotation: 0,
  fill: '#ffffff', stroke: '#000000', strokeWidth: 20,
};
const triangle: Triangle = { ...rectangle, id: 'triangle', type: 'triangle' };
const arrow: Arrow = { ...rectangle, id: 'arrow', type: 'arrow' };
const circle: Circle = {
  id: 'circle', type: 'circle', x: 50, y: 30,
  radius: 30, rotation: 0,
  fill: '#ffffff', stroke: '#000000', strokeWidth: 20,
};
const camera: Camera = { scale: 2, offsetX: 0, offsetY: 0 };

function makeContext() {
  const calls: string[] = [];
  const record = (name: string) => vi.fn(() => { calls.push(name); });
  const context = {
    save: record('save'), restore: record('restore'),
    translate: record('translate'), rotate: record('rotate'),
    beginPath: record('beginPath'), rect: record('rect'),
    arc: record('arc'), moveTo: record('moveTo'),
    lineTo: record('lineTo'), closePath: record('closePath'),
    fill: record('fill'), clip: record('clip'), stroke: record('stroke'),
  } as unknown as CanvasRenderingContext2D;

  return { context, calls };
}

describe('inward shape strokes', () => {
  it.each([
    ['rectangle', renderRectangle, rectangle],
    ['triangle', renderTriangle, triangle],
    ['circle', renderCircle, circle],
    ['arrow', renderArrow, arrow],
  ] as const)('%s clips the doubled stroke to its original path', (_name, render, shape) => {
    const { context, calls } = makeContext();
    render(context, shape as never, camera);

    expect(calls.indexOf('fill')).toBeLessThan(calls.indexOf('clip'));
    expect(calls.indexOf('clip')).toBeLessThan(calls.indexOf('stroke'));
    expect(context.lineWidth).toBe(shape.strokeWidth * camera.scale * 2);
  });

  it('keeps selection bounds independent of stroke width', () => {
    expect(getRectangleBounds(rectangle)).toEqual(getRectangleBounds({ ...rectangle, strokeWidth: 2 }));
    expect(getTriangleBounds(triangle)).toEqual(getTriangleBounds({ ...triangle, strokeWidth: 2 }));
    expect(getArrowBounds(arrow)).toEqual(getArrowBounds({ ...arrow, strokeWidth: 2 }));
    expect(getCircleBounds(circle)).toEqual(getCircleBounds({ ...circle, strokeWidth: 2 }));
  });

  it('does not select points outside the shape just because its stroke is thick', () => {
    expect(hitTestRectangle({ x: 105, y: 30 }, rectangle)).toBe(false);
    expect(hitTestCircle({ x: 85, y: 30 }, circle)).toBe(false);
    expect(hitTestArrow({ x: 105, y: 30 }, arrow)).toBe(false);
  });
});
