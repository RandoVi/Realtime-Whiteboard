import type { BoardObject } from "@common/types";
import type { Interaction } from "../../interaction/Interaction";
import { getObjectById } from "../../objects/getObjectById";

export function getInspectedObject(
  objects: BoardObject[],
  selectedObjectId: string | null,
  interaction: Interaction,
): BoardObject | undefined {
  if (!selectedObjectId) {
    return undefined;
  }

  const object = getObjectById(objects, selectedObjectId);

  if (!object) {
    return undefined;
  }

  if (interaction.type === "moving") {
    return interaction.preview.find(preview => preview.id === selectedObjectId) ?? object;
  }

  if (
    (interaction.type === "resizing" || interaction.type === "rotating" || interaction.type === "appendingStroke") &&
    interaction.objectId === selectedObjectId
  ) {
    return interaction.preview;
  }

  return object;
}
