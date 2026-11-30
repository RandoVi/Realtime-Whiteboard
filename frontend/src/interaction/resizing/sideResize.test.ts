import { describe, expect, it, vi } from 'vitest';
import type { Arrow, CanvasText, Circle, Rectangle, Textbox, Triangle } from '@common/shapes';
import type { CanvasInteractionContext } from '../CanvasInteractionContext';
import { getResizeHandles } from '../selection/getResizeHandles';
import { getSelectionBounds } from '../selection/getSelectionBounds';
import { getSelectionHandle } from '../selection/getSelectionHandle';
import { getSelectionCursor } from '../selection/getSelectionCursor';
import { rotatePoint } from '../helpers/rotatePoint';
import { beginResize } from './beginResize';
import { updateResize } from './updateResize';
import { resizeObject } from '../../objects/resizeObject';
import type { ResizeHandle } from '../../types/selection';
import { handleResizeMouseUp } from './finishResize';

const rectangle: Rectangle = {
  id: 'rectangle', type: 'rectangle', x: 10, y: 20,
  width: 100, height: 50, rotation: 0,
  fill: '#fff', stroke: '#000', strokeWidth: 2,
};
const camera = { scale: 1, offsetX: 0, offsetY: 0 };

type Box = Rectangle | Triangle | Arrow | CanvasText | Textbox;

function oppositeAnchor(object: Box, handle: ResizeHandle) {
  const center = {
    x: object.x + object.width / 2,
    y: object.y + object.height / 2,
  };
  const left = object.x;
  const right = object.x + object.width;
  const top = object.y;
  const bottom = object.y + object.height;
  const middleX = (left + right) / 2;
  const middleY = (top + bottom) / 2;
  const local = {
    nw: { x: right, y: bottom },
    ne: { x: left, y: bottom },
    sw: { x: right, y: top },
    se: { x: left, y: top },
    n: { x: middleX, y: bottom },
    s: { x: middleX, y: top },
    w: { x: right, y: middleY },
    e: { x: left, y: middleY },
  }[handle];
  return rotatePoint(local, center, object.rotation);
}

function expectAnchorFixed(preview: Box, original: Box, handle: ResizeHandle) {
  const before = oppositeAnchor(original, handle);
  const after = oppositeAnchor(preview, handle);
  expect(after.x).toBeCloseTo(before.x);
  expect(after.y).toBeCloseTo(before.y);
}

describe('side resize handles', () => {
  it('shows and hit-tests four side handles on box shapes', () => {
    const shapes: (Rectangle | Triangle | Arrow)[] = [
      rectangle,
      { ...rectangle, id: 'triangle', type: 'triangle' },
      { ...rectangle, id: 'arrow', type: 'arrow' },
    ];

    for (const shape of shapes) {
      const handles = getResizeHandles(getSelectionBounds(shape), camera);
      expect(handles).toHaveLength(8);
      expect(handles.find(handle => handle.type === 'w')).toMatchObject({ x: 6, y: 45 });
      expect(handles.find(handle => handle.type === 'e')).toMatchObject({ x: 114, y: 45 });
      expect(handles.find(handle => handle.type === 'n')).toMatchObject({ x: 60, y: 16 });
      expect(handles.find(handle => handle.type === 's')).toMatchObject({ x: 60, y: 74 });

      for (const handle of handles.filter(item => ['w', 'e', 'n', 's'].includes(item.type))) {
        expect(getSelectionHandle(shape, handle, camera)).toBe(handle.type);
      }
      expect(getSelectionHandle(shape, { x: 112, y: 35 }, camera)).toBe('e');
      expect(getSelectionHandle(shape, { x: 35, y: 18 }, camera)).toBe('n');
    }
  });

  it('keeps circle handles on the four corners', () => {
    const circle: Circle = {
      id: 'circle', type: 'circle', x: 60, y: 45,
      radius: 25, rotation: 0,
      fill: '#fff', stroke: '#000', strokeWidth: 2,
    };
    expect(getSelectionHandle(circle, { x: 89, y: 45 }, camera)).toBeNull();
  });

  it('starts a drag from the right-side handle and changes width only', () => {
    const context = {
      canvas: { style: { cursor: '' } },
      interactionRef: { current: { type: 'idle' } },
      document: { objectsRef: { current: [rectangle] } },
      editor: { execute: vi.fn() },
      presence: { send: vi.fn() },
      requestRender: vi.fn(),
    } as unknown as CanvasInteractionContext;

    expect(beginResize({
      selectedObject: rectangle,
      pointer: { x: 112, y: 35 },
      world: { x: 112, y: 35 },
      camera,
      interactionRef: context.interactionRef,
      context,
    })).toBe(true);

    expect(updateResize({
      world: { x: 148, y: 90 },
      context,
      constrain: false,
    })).toBe(true);
    expect(context.interactionRef.current).toMatchObject({
      handle: 'e',
      preview: { x: 10, y: 20, width: 140, height: 50 },
    });
  });

  it('anchors the opposite edge when dragging west or south', () => {
    const west = structuredClone(rectangle);
    resizeObject(west, rectangle, 'w', { x: -20, y: 100 }, false);
    expect(west).toMatchObject({ x: -20, y: 20, width: 130, height: 50 });

    const south = structuredClone(rectangle);
    resizeObject(south, rectangle, 's', { x: 150, y: 100 }, false);
    expect(south).toMatchObject({ x: 10, y: 20, width: 100, height: 80 });
  });

  it('resizes the local X or Y axis on rotated box shapes', () => {
    const center = { x: 60, y: 45 };
    const rotated = { ...rectangle, rotation: Math.PI / 2 };

    for (const shape of [
      rotated,
      { ...rotated, id: 'triangle', type: 'triangle' as const },
      { ...rotated, id: 'arrow', type: 'arrow' as const },
    ]) {
      const eastSide = rotatePoint({ x: 112, y: 35 }, center, shape.rotation);
      expect(getSelectionHandle(shape, eastSide, camera)).toBe('e');

      const east = structuredClone(shape);
      resizeObject(east, shape, 'e', rotatePoint({ x: 150, y: 100 }, center, shape.rotation), false);
      expect(east).toMatchObject({ width: 140, height: 50 });
      expectAnchorFixed(east, shape, 'e');

      const north = structuredClone(shape);
      resizeObject(north, shape, 'n', rotatePoint({ x: 150, y: 0 }, center, shape.rotation), false);
      expect(north).toMatchObject({ width: 100, height: 70 });
      expectAnchorFixed(north, shape, 'n');
    }
  });

  it('keeps the opposite anchor fixed across repeated 45-degree resizes and commit', () => {
    const original = { ...rectangle, rotation: Math.PI / 4 };
    const center = { x: 60, y: 45 };
    const localPoints: Record<ResizeHandle, { x: number; y: number }> = {
      nw: { x: -20, y: 0 }, ne: { x: 150, y: 0 },
      sw: { x: -20, y: 100 }, se: { x: 150, y: 100 },
      n: { x: 60, y: 0 }, s: { x: 60, y: 100 },
      w: { x: -20, y: 45 }, e: { x: 150, y: 45 },
    };

    for (const shape of [
      original,
      { ...original, id: 'triangle', type: 'triangle' as const },
      { ...original, id: 'arrow', type: 'arrow' as const },
    ]) {
      for (const handle of Object.keys(localPoints) as ResizeHandle[]) {
        const preview = structuredClone(shape);
        const world = rotatePoint(localPoints[handle], center, shape.rotation);
        resizeObject(preview, shape, handle, world, false);
        expectAnchorFixed(preview, shape, handle);

        const first = { ...preview };
        resizeObject(preview, shape, handle, world, false);
        expect(preview.x).toBeCloseTo(first.x);
        expect(preview.y).toBeCloseTo(first.y);
        expectAnchorFixed(preview, shape, handle);
      }
    }

    const preview = structuredClone(original);
    const world = rotatePoint(localPoints.e, center, original.rotation);
    resizeObject(preview, original, 'e', world, true);
    expectAnchorFixed(preview, original, 'e');

    const execute = vi.fn();
    const context = {
      interactionRef: { current: {
        type: 'resizing', objectId: original.id, original,
        preview, handle: 'e', offset: { x: 0, y: 0 },
      } },
      editor: { execute }, presence: { send: vi.fn() },
    } as unknown as CanvasInteractionContext;
    expect(handleResizeMouseUp({ context })).toBe(true);
    const command = execute.mock.calls[0][0];
    expectAnchorFixed({ ...original, ...command.updates }, original, 'e');
  });

  it('shows an axis-appropriate cursor, including on rotated objects', () => {
    expect(getSelectionCursor('e')).toBe('ew-resize');
    expect(getSelectionCursor('n')).toBe('ns-resize');
    expect(getSelectionCursor('e', Math.PI / 2)).toBe('ns-resize');
    expect(getSelectionCursor('n', Math.PI / 2)).toBe('ew-resize');
  });

  it('keeps the other dimension fixed when resizing text from a side', () => {
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({ measureText: (text: string) => ({ width: text.length * 10 }) }),
      }),
    });
    try {
      const text: CanvasText = {
        id: 'text', type: 'text', x: 10, y: 20,
        width: 100, height: 80, rotation: 0,
        text: 'Hello', fontSize: 20, fontFamily: 'sans-serif', fontWeight: 500,
        fill: '#000',
      };
      const preview = structuredClone(text);
      resizeObject(preview, text, 'w', { x: -20, y: 100 }, false);
      expect(preview).toMatchObject({ x: -20, y: 20, width: 130, height: 80 });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps rotated text and sticky notes anchored when resizing', () => {
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({ measureText: (text: string) => ({ width: text.length * 10 }) }),
      }),
    });
    try {
      const text: CanvasText = {
        id: 'text', type: 'text', x: 10, y: 20,
        width: 160, height: 120, rotation: Math.PI / 4,
        text: 'Hello', fontSize: 20, fontFamily: 'sans-serif', fontWeight: 500,
        fill: '#000',
      };
      const note: Textbox = { ...text, id: 'note', type: 'textbox', background: '#fff' };
      const center = { x: 90, y: 80 };

      for (const shape of [text, note]) {
        for (const [handle, local] of [
          ['e', { x: 200, y: 80 }],
          ['se', { x: 200, y: 160 }],
        ] as const) {
          const preview = structuredClone(shape);
          resizeObject(preview, shape, handle, rotatePoint(local, center, shape.rotation), false);
          expectAnchorFixed(preview, shape, handle);
        }
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('stops horizontal text resizing before wrapping would change its height', () => {
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({ measureText: (text: string) => ({ width: text.length * 10 }) }),
      }),
    });
    try {
      const text: CanvasText = {
        id: 'text', type: 'text', x: 10, y: 20,
        width: 160, height: 60, rotation: 0,
        text: 'Hello world', fontSize: 20, fontFamily: 'sans-serif', fontWeight: 500,
        fill: '#000',
      };
      const preview = structuredClone(text);
      resizeObject(preview, text, 'w', { x: 90, y: 100 }, false);

      expect(preview.width).toBeGreaterThan(80);
      expect(preview.width).toBeLessThan(160);
      expect(preview.height).toBe(60);
      expect(preview.x + preview.width).toBe(170);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps Ctrl square resizing available from a side handle', () => {
    const preview = structuredClone(rectangle);
    resizeObject(preview, rectangle, 'e', { x: 150, y: 100 }, true);
    expect(preview).toMatchObject({ x: 10, y: -25, width: 140, height: 140 });
  });
});
