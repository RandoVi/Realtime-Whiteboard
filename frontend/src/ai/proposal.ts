import type { BoardObject } from "@common/types";
import type { EditorCommand } from "@common/commands";
import { fitTextCommand } from "../editor/commands/fitTextCommand";

export type AiProposal = {
  summary: string;
  commands: EditorCommand[];
  sourceObjects: BoardObject[];
};

export function describeAiChanges(proposal: AiProposal): string {
  const created = new Map<string, number>();
  const updated = new Set<string>();
  const content = new Set<string>();
  const addContent = (value: string) => {
    const normalized = value.replace(/\s+/g, " ").trim();
    if (normalized) content.add(normalized.length > 120 ? `${normalized.slice(0, 117)}…` : normalized);
  };
  for (const command of proposal.commands) {
    if (command.type === "createBoardObject") {
      const type = command.boardObject.type;
      created.set(type, (created.get(type) ?? 0) + 1);
      if ("text" in command.boardObject && typeof command.boardObject.text === "string") {
        addContent(command.boardObject.text);
      }
    } else if (command.type === "updateBoardObject") {
      updated.add(command.boardObjectId);
      if ("text" in command.updates && typeof command.updates.text === "string") {
        addContent(command.updates.text);
      }
    }
  }
  const labels: Record<string, string> = {
    text: "text object", textbox: "sticky note", stroke: "drawing",
  };
  const parts: string[] = [];
  if (created.size) {
    const details = [...created].map(([type, count]) => {
      const name = labels[type] ?? type;
      return `${count} ${name}${count === 1 ? "" : "s"}`;
    });
    parts.push(`Created ${details.join(", ")}`);
  }
  if (updated.size) parts.push(`Updated ${updated.size} existing object${updated.size === 1 ? "" : "s"}`);
  const overview = parts.join("; ") || `${proposal.commands.length} board changes`;
  const excerpts = [...content];
  if (!excerpts.length) return overview;
  const shown = excerpts.slice(0, 12).map(value => JSON.stringify(value)).join(", ");
  const remaining = excerpts.length - 12;
  return `${overview}\nContent: ${shown}${remaining > 0 ? `, and ${remaining} more text items` : ""}`;
}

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
  return applyAiCommands(objects, commands).objects;
}

export function prepareAiCommands(objects: BoardObject[], commands: EditorCommand[]): EditorCommand[] {
  return applyAiCommands(objects, commands).commands;
}

function applyAiCommands(objects: BoardObject[], commands: EditorCommand[]): {
  objects: BoardObject[]; commands: EditorCommand[];
} {
  const result = structuredClone(objects);
  const prepared: EditorCommand[] = [];
  for (const raw of commands) {
    const command = fitTextCommand(raw, result);
    prepared.push(command);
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
  return { objects: result, commands: prepared };
}
