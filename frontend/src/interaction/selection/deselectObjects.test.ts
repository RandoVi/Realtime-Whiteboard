import { expect, it, vi } from "vitest";
import type { CanvasInteractionContext } from "../CanvasInteractionContext";
import { deselectObjects } from "./deselectObjects";

it("clears selection and cancels an active object preview", () => {
  const selectObject = vi.fn();
  const send = vi.fn();
  const requestRender = vi.fn();
  const context = {
    interactionRef: { current: { type: "moving" } },
    presence: { send },
    selectObject,
    requestRender,
  } as unknown as CanvasInteractionContext;

  deselectObjects(context);

  expect(context.interactionRef.current.type).toBe("idle");
  expect(send).toHaveBeenCalledWith({ type: "objectPreview", previewType: "clear" });
  expect(selectObject).toHaveBeenCalledWith(null);
  expect(requestRender).toHaveBeenCalledOnce();
});
