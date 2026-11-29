import { resizeObject } from "../../objects/resizeObject"
import type { BoardObject, Point } from "@common/types";
import { getObjectById } from "../../objects/getObjectById"
import { sendObjectPreview } from "../helpers/sendObjectPreview"
import type { CanvasInteractionContext } from "../CanvasInteractionContext"
import { getObjectResizeUpdates } from "../helpers/getObjectResizeUpdates";

type BoxObject = Extract<BoardObject, {
  x: number;
  y: number;
  width: number;
  height: number;
}>;

function hasBoxDimensions(object: BoardObject): object is BoxObject {
  return 'x' in object && 'y' in object &&
    'width' in object && 'height' in object;
}

type Args = {
  world: Point
  context: CanvasInteractionContext
  constrain: boolean
  axisOnly?: boolean
}

export function updateResize({
  world,
  context,
  constrain,
  axisOnly = false,
}: Args): boolean {

  const {
    interactionRef,
    document,
    presence,
    requestRender,
  } = context;

  if (interactionRef.current.type !== "resizing") {
    return false;
  }

  const interaction = interactionRef.current;

  const resizePoint = {
    x: world.x - interaction.offset.x,
    y: world.y - interaction.offset.y,
  };

  const hasTwoAxes =
    hasBoxDimensions(interaction.original) &&
    hasBoxDimensions(interaction.preview);

  const lockToAxis = constrain && axisOnly && hasTwoAxes;

  if (!lockToAxis) {
    interaction.axisLock = undefined;
  }

  resizeObject(
    interaction.preview,
    interaction.original,
    interaction.handle,
    resizePoint,
    constrain && !lockToAxis,
  );

  if (
    lockToAxis &&
    hasBoxDimensions(interaction.original) &&
    hasBoxDimensions(interaction.preview)
  ) {
    const original = interaction.original;
    const preview = interaction.preview;

    if (!interaction.axisLock) {
      const widthChange = Math.abs(preview.width - original.width);
      const heightChange = Math.abs(preview.height - original.height);

      if (widthChange > 0 || heightChange > 0) {
        interaction.axisLock = widthChange >= heightChange ? 'x' : 'y';
      }
    }

    if (interaction.axisLock === 'x') {
      preview.y = original.y;
      preview.height = original.height;
    } else if (interaction.axisLock === 'y') {
      preview.x = original.x;
      preview.width = original.width;
    }
  }

  const boardObject = getObjectById(
    document.objectsRef.current,
    interaction.objectId,
  );

  if (!boardObject) {
    return false;
  }

  sendObjectPreview({
    presence,
    objects: [
      {
        objectId: boardObject.id,
        updates: getObjectResizeUpdates(interaction.preview),
      },
    ],
  });

  requestRender();

  return true;
}
