import { expect, it } from "vitest";
import { contrastOutline } from "./contrastOutline";

it("chooses an opaque outline opposite to light and dark ink", () => {
  expect(contrastOutline("#E5E7EB")).toBe("#111827");
  expect(contrastOutline("#1F2937")).toBe("#FFFFFF");
  expect(contrastOutline("#fff")).toBe("#111827");
  expect(contrastOutline("rgb(31, 41, 55)")).toBe("#FFFFFF");
});
