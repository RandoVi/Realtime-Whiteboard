import type { Point } from "@common/types";
import type { CanvasInteractionContext } from "../CanvasInteractionContext";
import { sendObjectPreview } from "../helpers/sendObjectPreview";
import { clearObjectPreview } from "../helpers/clearObjectPreview";
import { updateCursor } from "../updateCursor";

export function beginAppendStroke({
  world,
  context,
}: {
  world: Point;
  context: CanvasInteractionContext;
}): boolean {
  const selected = context.getSelectedObject();
  if (selected?.type !== "stroke" || !selected.continuousDraw) {
    return false;
  }

  const original = structuredClone(selected);
  const preview = structuredClone(selected);
  const segment = [{ ...world }];
  preview.points.push({ ...world });
  preview.breaks = [...(preview.breaks ?? []), original.points.length];

  context.interactionRef.current = {
    type: "appendingStroke",
    objectId: selected.id,
    start: { ...world },
    original,
    preview,
    segment,
  };
  sendObjectPreview({
    presence: context.presence,
    objects: [{ objectId: preview.id, updates: { points: preview.points, breaks: preview.breaks } }],
  });
  context.requestRender();
  updateCursor(context);
  return true;
}

export function updateAppendStroke({
  world,
  context,
  constrain,
}: {
  world: Point;
  context: CanvasInteractionContext;
  constrain: boolean;
}): boolean {
  const interaction = context.interactionRef.current;
  if (interaction.type !== "appendingStroke") return false;

  if (constrain) {
    interaction.segment = [{ ...interaction.start }, { ...world }];
  } else {
    interaction.segment.push({ ...world });
  }
  interaction.preview.points = [...interaction.original.points, ...interaction.segment];
  sendObjectPreview({
    presence: context.presence,
    objects: [{
      objectId: interaction.preview.id,
      updates: { points: interaction.preview.points, breaks: interaction.preview.breaks },
    }],
  });
  context.requestRender();
  return true;
}

export function finishAppendStroke(context: CanvasInteractionContext): boolean {
  const interaction = context.interactionRef.current;
  if (interaction.type !== "appendingStroke") return false;

  context.editor.execute({
    type: "updateBoardObject",
    boardObjectId: interaction.preview.id,
    updates: { points: interaction.preview.points, breaks: interaction.preview.breaks },
  });
  clearObjectPreview({ presence: context.presence });
  context.interactionRef.current = { type: "idle" };
  context.requestRender();
  return true;
}
