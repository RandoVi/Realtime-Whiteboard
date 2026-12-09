import { expect, it, vi } from "vitest";
import type { CanvasText } from "@common/shapes/CanvasText";
import type { Camera } from "../camera/Camera";
import { renderObjects } from "./renderObjects";

const render = vi.hoisted(() => vi.fn());
vi.mock("../objects/registry/getObjectHandler", () => ({
  getObjectHandler: () => ({ render }),
}));

it("uses light default ink on dark and twin boards without changing saved text", () => {
  const text: CanvasText = {
    id: "text", type: "text", x: 0, y: 0, width: 100, height: 30,
    rotation: 0, text: "Board", fontSize: 16, fontFamily: "Arial",
    fontWeight: 400, fill: "#1F2937",
    runs: [{ start: 0, end: 5, fill: "#1F2937" }],
  };
  const camera: Camera = { scale: 1, offsetX: 0, offsetY: 0 };

  for (const mode of ["dark", "twinOcean", "twinViolet", "twinAmber"] as const) {
    render.mockClear();
    renderObjects({} as CanvasRenderingContext2D, [text], camera, { type: "idle" },
      new Map(), [], mode);
    expect(render.mock.calls[0][1]).toMatchObject({
      fill: "#E5E7EB", runs: [{ fill: "#E5E7EB" }],
    });
  }
  expect(text.fill).toBe("#1F2937");
  expect(text.runs?.[0].fill).toBe("#1F2937");
});
