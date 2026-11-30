import type { BoardObject, Point } from '@common/types';
import type { Interaction } from '../Interaction';
import { updatePreviewObject } from '../../objects/updatePreviewObject';

type DrawingInteraction = Extract<Interaction, { type: 'drawing' }>;
type BoxShape = Extract<BoardObject, { width: number; height: number }>;

function isBoxShape(object: BoardObject): object is BoxShape {
  return 'width' in object && 'height' in object;
}

function isTextShape(object: BoxShape): boolean {
  return object.type === 'text' || object.type === 'textbox';
}

export function applyDrawingModifiers(
  interaction: DrawingInteraction,
  current: Point,
  constrain: boolean,
) {
  const { preview, start } = interaction;
  updatePreviewObject(preview, start, current, constrain);

  if (!isBoxShape(preview)) {
    return;
  }

  if (constrain && preview.type !== 'rectangle') {
    const size = Math.max(Math.abs(preview.width), Math.abs(preview.height));
    if (isTextShape(preview)) {
      preview.width = size;
      preview.height = size;
      preview.x = current.x < start.x ? start.x - size : start.x;
      preview.y = current.y < start.y ? start.y - size : start.y;
    } else {
      preview.width = (Math.sign(current.x - start.x) || 1) * size;
      preview.height = (Math.sign(current.y - start.y) || 1) * size;
    }
  }
}
