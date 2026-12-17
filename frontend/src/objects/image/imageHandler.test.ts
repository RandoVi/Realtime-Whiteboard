import { expect, test } from 'vitest';
import type { BoardImage } from '@common/shapes';
import { imageHandler } from './imageHandler';

test('resizing an image keeps its source aspect ratio', () => {
  const original: BoardImage = { id: 'image', type: 'image', x: 10, y: 20,
    width: 800, height: 400, rotation: 0, url: 'https://example.com/image.jpg', publicId: 'image' };
  const preview = { ...original };
  imageHandler.resize?.(preview, original, 'se', { x: 1210, y: 620 }, false);
  expect(preview.width / preview.height).toBe(2);
  expect(preview.x).toBe(10);
  expect(preview.y).toBe(20);
});
