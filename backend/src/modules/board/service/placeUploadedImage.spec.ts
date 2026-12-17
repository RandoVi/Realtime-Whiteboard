import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeUploadedImage } from './placeUploadedImage';

test('large uploaded images fit the visible canvas and stay centered', () => {
  const image = placeUploadedImage(2400, 1600, 100, 200, 1600, 1000, 1);
  assert.deepEqual(image, { x: -462.5, y: -175, width: 1125, height: 750 });
});

test('small uploaded images keep their native pixel size', () => {
  const image = placeUploadedImage(300, 200, 0, 0, 1600, 1000, 1);
  assert.deepEqual(image, { x: -150, y: -100, width: 300, height: 200 });
});
