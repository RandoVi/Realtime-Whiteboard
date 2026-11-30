import { expect, it, vi } from "vitest";
import type { Editor } from "../../editor/Editor";
import { handleKeyDown } from "./handleKeyDown";

it("keeps board shortcuts out of focused inspector inputs", () => {
  const execute = vi.fn();
  const setShowCoordinates = vi.fn();
  const deselectObjects = vi.fn();
  const handler = handleKeyDown({
    setShowCoordinates,
    getSelectedObjectId: () => "shape-1",
    editor: { execute } as unknown as Editor,
    updateInteractionAtCurrentPointer: vi.fn(),
    deselectObjects,
  });
  const input = { closest: () => ({}) };
  handler({ key: "Backspace", target: input } as unknown as KeyboardEvent);
  handler({ key: "Delete", target: input } as unknown as KeyboardEvent);
  handler({ key: "m", target: input } as unknown as KeyboardEvent);
  expect(execute).not.toHaveBeenCalled();
  expect(setShowCoordinates).not.toHaveBeenCalled();

  handler({ key: "Delete", target: null } as unknown as KeyboardEvent);
  expect(execute).toHaveBeenCalledWith({
    type: "deleteBoardObject",
    boardObjectId: "shape-1",
  });

  const preventDefault = vi.fn();
  handler({ key: "Escape", target: null, preventDefault } as unknown as KeyboardEvent);
  expect(deselectObjects).toHaveBeenCalledOnce();
  expect(preventDefault).toHaveBeenCalledOnce();
});
