import type { CanvasInteractionContext } from "../CanvasInteractionContext";
import { clearObjectPreview } from "../helpers/clearObjectPreview";

export function deselectObjects(context: CanvasInteractionContext): void {
  const interaction = context.interactionRef.current;
  if (
    interaction.type === "drawing" ||
    interaction.type === "moving" ||
    interaction.type === "groupMoving" ||
    interaction.type === "resizing" ||
    interaction.type === "rotating" ||
    interaction.type === "appendingStroke"
  ) {
    clearObjectPreview({ presence: context.presence });
    context.interactionRef.current = { type: "idle" };
  } else if (interaction.type === "selecting") {
    context.interactionRef.current = { type: "idle" };
  }

  context.selectObject(null);
  context.requestRender();
}
