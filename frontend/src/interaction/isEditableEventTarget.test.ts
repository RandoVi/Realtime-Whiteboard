import { expect, it } from "vitest";
import { isEditableEventTarget } from "./isEditableEventTarget";

it("recognizes inspector inputs and editable content as typing targets", () => {
  const input = { closest: (selector: string) => selector.includes("input") ? {} : null };
  expect(isEditableEventTarget(input as unknown as EventTarget)).toBe(true);
  expect(isEditableEventTarget({ isContentEditable: true } as unknown as EventTarget)).toBe(true);
  expect(isEditableEventTarget({ closest: () => null } as unknown as EventTarget)).toBe(false);
  expect(isEditableEventTarget(null)).toBe(false);
});
