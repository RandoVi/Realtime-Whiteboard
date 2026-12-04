import type { MutableRefObject } from "react";
import type { Editor } from "./Editor";
import { getObjectById } from "../objects/getObjectById";
import type { EditorCommand } from "@common/commands";
import type { BoardDocument } from "../document/Document";
import type { Collaboration } from "../network/collaboration/Collaboration";
import type { ExecuteOptions } from "./Editor";
import { duplicateObject } from "./duplicateObject";
import { EditorHistory } from "./history/EditorHistory";
import type { HistoryEntry } from "./history/HistoryEntry";
import { getCurrentUser } from "../network/currentUser";
import { fitTextCommand } from "./commands/fitTextCommand";
import { createInverseCommand } from "./commands/createInverseCommand";
import { applyEditorCommand } from "./commands/applyEditorCommand";


type Args = {
  document: BoardDocument;

  selectedObjectIdRef: MutableRefObject<string | null>;

  setSelectedObjectId: (id: string | null) => void;

  requestRender: () => void;

  collaboration: Collaboration;

  onDocumentChange: () => void;
};


export function createEditor({
  document,
  selectedObjectIdRef,
  setSelectedObjectId,
  requestRender,
  collaboration,
  onDocumentChange,
}: Args): Editor {


  const history = new EditorHistory();
  const objectVersions = new Map<string, number>();

  function getObjectVersion(objectId: string): number {
    return objectVersions.get(objectId) ?? 0;
  }

  function incrementObjectVersion(objectId: string): number {
    const previous = getObjectVersion(objectId);

    const next = previous + 1;

    objectVersions.set(objectId, next);

    // console.log(
    //   "[VERSION]",
    //   objectId,
    //   `${previous} -> ${next}`
    // );

    return next;
  }

  function setObjectVersion(
    objectId: string,
    version: number
  ): void {
    objectVersions.set(objectId, version);

    // console.log(
    //   "[VERSION]",
    //   objectId,
    //   `-> ${version}`
    // );
  }

  function getAffectedObjectIds(
    command: EditorCommand
  ): string[] {
    switch (command.type) {
      case "createBoardObject":
        return [command.boardObject.id];

      case "updateBoardObject":
        return [command.boardObjectId];

      case "deleteBoardObject":
        return [command.boardObjectId];

      case "bringBoardObjectToFront":
        return [];
      case "bringBoardObjectsToFront":
        return [];
    }
  }


  function resetHistory() {
    history.clear();
    objectVersions.clear();
  }


  function canUndoEntry(
    entry: HistoryEntry
  ): boolean {

    for (const [objectId, version] of Object.entries(
      entry.afterVersions
    )) {

      const currentVersion =
        getObjectVersion(objectId);

      if (currentVersion !== version) {
        return false;
      }
    }

    return true;
  }

  function getSelectedObject() {
    if (!selectedObjectIdRef.current) {
      return undefined;
    }

    return getObjectById(
      document.objectsRef.current,
      selectedObjectIdRef.current
    );
  }

  function deleteSelectedObject() {

    const objectId = selectedObjectIdRef.current

    if (!objectId) {
      return
    }


    execute({
      type: "deleteBoardObject",
      boardObjectId: objectId,
    })

  }

  function duplicateSelectedObject() {

    const object = getSelectedObject();

    if (!object) {
      return;
    }

    const duplicated = duplicateObject(object);

    if (!duplicated) {
      throw new Error(`Cannot duplicate ${object.type}`)
    }

    execute({
      type: "createBoardObject",
      boardObject: duplicated,
    });

    selectedObjectIdRef.current = duplicated.id;
    setSelectedObjectId(duplicated.id);
  }

  // Bind a property of the selected object to an input field
  function bindProperty(property: string) {
    return (value: unknown) => {
      const object = getSelectedObject();

      if (!object) {
        return;
      }

      execute({
        type: "updateBoardObject",
        boardObjectId: object.id,
        updates: {
          [property]: value,
          ...(property === "text" && object.type === "text" ? { runs: [] } : {}),
        },
      });
    };
  }

  function execute(
    command: EditorCommand,
    options?: ExecuteOptions
  ): Record<string, number> {
    return executeBatch([command], options);
  }

  function executeBatch(
    commands: EditorCommand[],
    options?: ExecuteOptions,
  ): Record<string, number> {
    if (commands.length === 0) return {};

    const shouldRecordHistory = options?.recordHistory !== false;
    const draftObjects = structuredClone(document.objectsRef.current);
    const draftSelection = { current: selectedObjectIdRef.current };
    const prepared: { command: EditorCommand; inverse?: EditorCommand }[] = [];

    // Prepare the whole batch against a copy before changing the live document.
    for (const original of commands) {
      const command = options?.broadcast !== false
        ? fitTextCommand(original, draftObjects)
        : original;
      if (command.type === "createBoardObject") {
        if (draftObjects.some(object => object.id === command.boardObject.id)) {
          throw new Error(`Object ${command.boardObject.id} already exists`);
        }
        if (command.beforeObjectId && !draftObjects.some(object => object.id === command.beforeObjectId)) {
          throw new Error(`Object ${command.beforeObjectId} does not exist`);
        }
      } else if (command.type === "updateBoardObject" || command.type === "deleteBoardObject") {
        if (!draftObjects.some(object => object.id === command.boardObjectId)) {
          throw new Error(`Object ${command.boardObjectId} does not exist`);
        }
      }

      const inverse = shouldRecordHistory
        ? createInverseCommand(command, draftObjects)
        : undefined;
      if (commands.length > 1 && shouldRecordHistory && !inverse) {
        throw new Error("This batch contains an edit that cannot be undone");
      }
      applyEditorCommand({
        command,
        objects: draftObjects,
        selectedObjectIdRef: draftSelection,
        setSelectedObjectId: () => {},
      });
      prepared.push({ command, inverse });
    }

    const beforeVersions: Record<string, number> = {};
    const afterVersions: Record<string, number> = {};
    for (const { command } of prepared) {
      for (const objectId of getAffectedObjectIds(command)) {
        beforeVersions[objectId] ??= getObjectVersion(objectId);
      }
      applyEditorCommand({
        command,
        objects: document.objectsRef.current,
        selectedObjectIdRef,
        setSelectedObjectId,
      });
      for (const objectId of getAffectedObjectIds(command)) {
        afterVersions[objectId] = incrementObjectVersion(objectId);
      }
    }

    if (shouldRecordHistory && prepared.every(item => item.inverse)) {
      const currentUser = getCurrentUser();

      if (currentUser) {
        const entry: HistoryEntry = {
          id: crypto.randomUUID(),
          userId: currentUser.userId,
          timestamp: Date.now(),

          commands: prepared.map(item => item.command),
          inverseCommands: prepared.map(item => item.inverse!),

          beforeVersions,
          afterVersions,
        };

        history.push(entry);
      }
    }

    if (options?.broadcast !== false) {
      for (const { command } of prepared) collaboration.send(command);
    }

    requestRender();
    onDocumentChange();

    return afterVersions;
  }

  function undo() {
    const currentUser = getCurrentUser();

    if (!currentUser) {
      return;
    }

    const entry = history.findUndoCandidate(
      entry =>
        entry.userId === currentUser.userId &&
        canUndoEntry(entry)
    );

    if (!entry) {
      return;
    }

    const removed =
      history.removeUndo(entry);

    if (!removed) {
      return;
    }

    executeBatch([...entry.inverseCommands].reverse(), {
      recordHistory: false,
    });

    for (const [objectId, version] of Object.entries(
      entry.beforeVersions
    )) {
      setObjectVersion(objectId, version);
    }

    history.pushRedo(entry);
  }

  function redo() {
    const entry = history.popRedo();

    if (!entry) {
      return;
    }

    executeBatch(entry.commands, {
      recordHistory: false,
    });

    for (const [objectId, version] of Object.entries(
      entry.afterVersions
    )) {
      setObjectVersion(objectId, version);
    }

    history.pushUndo(entry);
  }

  return {
    bindProperty,
    execute,
    executeBatch,
    undo,
    redo,
    //TODO: Move this logic out of here
    canUndo: () => {
      const currentUser = getCurrentUser();

      if (!currentUser) {
        return false;
      }

      return history.findUndoCandidate(
        entry =>
          entry.userId === currentUser.userId &&
          canUndoEntry(entry)
      ) !== undefined;
    },

    canRedo: () => history.canRedo(),

    resetHistory,
    getSelectedObject,
    deleteSelectedObject,
    duplicateSelectedObject,
  };
}
