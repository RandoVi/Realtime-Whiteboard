import type { EditorCommand } from "@common/commands";

export type HistoryEntry = {
  id: string;
  userId: string;
  timestamp: number;

  commands: EditorCommand[];
  inverseCommands: EditorCommand[];

  beforeVersions: Record<string, number>;
  afterVersions: Record<string, number>;
};
