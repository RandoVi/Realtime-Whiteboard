import { afterEach, expect, it, vi } from 'vitest';
import type { Arrow, CanvasText, Rectangle, Textbox, Triangle } from '@common/shapes';
import type { Interaction } from '../Interaction';
import { applyDrawingModifiers } from './applyDrawingModifiers';

const start = { x: 10, y: 20 };
const rectangle: Rectangle = {
  id: 'rectangle', type: 'rectangle', x: 10, y: 20,
  width: 0, height: 0, rotation: 0,
  fill: '#fff', stroke: '#000', strokeWidth: 2,
};

function drawing(preview: Rectangle | Triangle | Arrow | CanvasText | Textbox): Extract<Interaction, { type: 'drawing' }> {
  return { type: 'drawing', start, preview: structuredClone(preview) };
}

afterEach(() => vi.unstubAllGlobals());

it.each(['rectangle', 'triangle', 'arrow'] as const)('makes a %s square with Ctrl while creating it', type => {
  const interaction = drawing({ ...rectangle, type });
  applyDrawingModifiers(interaction, { x: 70, y: 20 }, true);

  expect(interaction.preview).toMatchObject({ width: 60, height: 60 });
});

it('keeps text minimums while making its creation bounds square', () => {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ measureText: (value: string) => ({ width: value.length * 10 }) }),
    }),
  });

  const text: CanvasText = {
    id: 'text', type: 'text', x: 10, y: 20,
    width: 250, height: 250, rotation: 0,
    text: 'Text', fontSize: 24, fontFamily: 'sans-serif', fontWeight: 500,
    fill: '#000',
  };
  const note: Textbox = { ...text, id: 'note', type: 'textbox', background: '#fff' };

  for (const shape of [text, note]) {
    const interaction = drawing(shape);
    applyDrawingModifiers(interaction, { x: 30, y: 40 }, true);

    expect('width' in interaction.preview && interaction.preview.width).toBe(
      'height' in interaction.preview && interaction.preview.height,
    );
    expect('width' in interaction.preview && interaction.preview.width).toBeGreaterThan(40);

  }
});
