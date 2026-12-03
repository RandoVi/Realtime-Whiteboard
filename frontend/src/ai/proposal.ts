import type { BoardObject } from "@common/types";
import type { EditorCommand } from "@common/commands";
import { fitTextCommand } from "../editor/commands/fitTextCommand";

export type AiProposal = {
  summary: string;
  commands: EditorCommand[];
  sourceObjects: BoardObject[];
};

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "undefined";
}

export function isAiProposalFresh(proposal: AiProposal, current: BoardObject[]): boolean {
  return proposal.sourceObjects.every(source => {
    const object = current.find(item => item.id === source.id);
    return object !== undefined && stableStringify(object) === stableStringify(source);
  }) && proposal.commands.every(command =>
    command.type !== "createBoardObject" || !current.some(object => object.id === command.boardObject.id));
}

export function materializeAiPreview(objects: BoardObject[], commands: EditorCommand[]): BoardObject[] {
  const result = structuredClone(objects);
  for (const raw of commands) {
    const command = fitTextCommand(raw, result);
    if (command.type === "createBoardObject") {
      const index = command.beforeObjectId
        ? result.findIndex(object => object.id === command.beforeObjectId) : -1;
      if (command.beforeObjectId && index < 0) {
        throw new Error(`Object ${command.beforeObjectId} does not exist`);
      }
      if (index >= 0) result.splice(index, 0, command.boardObject);
      else result.push(command.boardObject);
    } else if (command.type === "updateBoardObject") {
      const index = result.findIndex(object => object.id === command.boardObjectId);
      if (index >= 0) result[index] = { ...result[index]!, ...command.updates } as BoardObject;
    }
  }
  return result;
}
