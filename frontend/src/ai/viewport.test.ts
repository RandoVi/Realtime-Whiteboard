import { describe, expect, it } from "vitest";
import type { Rectangle } from "@common/shapes";
import type { AiProposal } from "./proposal";
import { fitCameraToAiRegion, getAiChangeRegion, isAiRegionVisible, planAiRegion } from "./viewport";

const rectangle: Rectangle = {
  id: "selected", type: "rectangle", x: 5000, y: 2000,
  width: 200, height: 100, rotation: 0,
  fill: "#ffffff", stroke: "#1E3A5F", strokeWidth: 2,
};

describe("AI planning region", () => {
  it("provides room for a plan even when the camera is zoomed in", () => {
    const region = planAiRegion({ x: 100, y: 200, width: 100, height: 60 }, []);
    expect(region).toEqual({ x: -850, y: -370, width: 2000, height: 1200 });
  });

  it("reserves a larger region for a mind map without depending on zoom", () => {
    const region = planAiRegion({ x: 100, y: 200, width: 100, height: 60 }, [],
      "Create a larger mind map about web development");
    expect(region).toEqual({ x: -1950, y: -1570, width: 4200, height: 3600 });
  });

  it("reserves enough space for a detailed mind map with many topics", () => {
    const region = planAiRegion({ x: 100, y: 200, width: 100, height: 60 }, [],
      "Create a detailed mind map of the Solar System with characteristics for each planet");
    expect(region).toEqual({ x: -3850, y: -12770, width: 8000, height: 26_000 });
  });

  it("reserves multi-row space for a 14-day travel plan", () => {
    const region = planAiRegion({ x: 100, y: 200, width: 100, height: 60 }, [],
      "Create a 14 day travel plan in Estonia, every day a new place");
    expect(region).toEqual({ x: -1450, y: -1520, width: 3200, height: 3500 });
  });

  it("scales the planning region for a 30-day itinerary", () => {
    const region = planAiRegion({ x: 100, y: 200, width: 100, height: 60 }, [],
      "Create a 30 day itinerary with one new place each day");
    expect(region).toEqual({ x: -2100, y: -3270, width: 4500, height: 7000 });
  });

  it("gives a complete binary decision tree room for all leaves", () => {
    const region = planAiRegion({ x: 100, y: 200, width: 100, height: 60 }, [],
      "Create a complete binary decision tree for 1 to 31");
    expect(region).toEqual({ x: -3350, y: -1020, width: 7000, height: 2500 });
  });

  it("reserves three generation rows for a family tree", () => {
    const region = planAiRegion({ x: 100, y: 200, width: 100, height: 60 }, [],
      "Create a family tree with three generations, showing parents, children, and relationships.");
    expect(region).toEqual({ x: -2350, y: -1070, width: 5000, height: 2600 });
  });

  it("reserves a wide region for an extensive fictional family", () => {
    const region = planAiRegion({ x: 100, y: 200, width: 100, height: 60 }, [],
      "Create an extensive multi-generational fictional family tree");
    expect(region).toEqual({ x: -5850, y: -2770, width: 12_000, height: 6000 });
  });

  it("keeps a very zoomed-out view from spreading one plan too far", () => {
    const region = planAiRegion({ x: 0, y: 0, width: 9000, height: 6000 }, []);
    expect(region).toEqual({ x: 2900, y: 2100, width: 3200, height: 1800 });
  });

  it("centers work on the selected objects", () => {
    const region = planAiRegion({ x: 0, y: 0, width: 800, height: 600 }, [rectangle]);
    expect(region.x + region.width / 2).toBe(5100);
    expect(region.y + region.height / 2).toBe(2050);
    expect(region.width).toBeGreaterThan(rectangle.width);
  });

  it("includes a selection that spans more than the default planning width", () => {
    const region = planAiRegion({ x: 0, y: 0, width: 800, height: 600 },
      [rectangle, { ...rectangle, id: "other", x: 7600 }]);
    expect(region.x).toBeLessThan(rectangle.x);
    expect(region.x + region.width).toBeGreaterThan(7600 + rectangle.width);
  });
});

describe("AI preview camera", () => {
  it("finds the changed area and fits it beside the chat panel", () => {
    const proposal: AiProposal = {
      summary: "Add two cards", sourceObjects: [], commands: [
        { type: "createBoardObject", boardObject: { ...rectangle, id: "one" } },
        { type: "createBoardObject", boardObject: { ...rectangle, id: "two", x: 6500 } },
      ],
    };
    const region = getAiChangeRegion(proposal, []);
    expect(region).toEqual({ x: 5000, y: 2000, width: 1700, height: 100 });
    const camera = fitCameraToAiRegion(region!, { width: 1200, height: 800 });
    const left = region!.x * camera.scale + camera.offsetX;
    const right = (region!.x + region!.width) * camera.scale + camera.offsetX;
    expect(left).toBeGreaterThanOrEqual(32);
    expect(right).toBeLessThanOrEqual(1200 - 400 - 32);
    expect(isAiRegionVisible(region!, camera, { width: 1200, height: 800 })).toBe(true);
  });

  it("keeps an already visible selected edit in the current camera view", () => {
    const region = { x: 100, y: 120, width: 80, height: 60 };
    const camera = { scale: 2, offsetX: 100, offsetY: 80 };
    expect(isAiRegionVisible(region, camera, { width: 1200, height: 800 })).toBe(true);
    expect(isAiRegionVisible({ ...region, x: 600 }, camera,
      { width: 1200, height: 800 })).toBe(false);
  });
});
