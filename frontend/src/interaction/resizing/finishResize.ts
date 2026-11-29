import { normalizeObject } from "../../objects/normalizeObject";
import type { CanvasInteractionContext } from "../CanvasInteractionContext"
import { getObjectResizeUpdates } from "../helpers/getObjectResizeUpdates";
import { clearObjectPreview } from "../helpers/clearObjectPreview";


type Args = {
  context: CanvasInteractionContext

}
// Handles the mouse up event for resizing a object
export function handleResizeMouseUp({
  context,
}: Args): boolean {

  const {
    interactionRef,
    editor,
    presence,
  } = context;

  const interaction = interactionRef.current;

  if (interaction.type !== "resizing") {
    return false;
  }

  const normalized = normalizeObject(interaction.preview);

  editor.execute({
    type: "updateBoardObject",
    boardObjectId: interaction.objectId,
    updates: getObjectResizeUpdates(normalized),
  });

  clearObjectPreview({ presence });

  interactionRef.current = {
    type: "idle",
  };

  return true;
}