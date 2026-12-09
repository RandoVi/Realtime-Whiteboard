import { afterEach, describe, expect, it, vi } from "vitest";
import type { Rectangle } from "@common/shapes";
import { describeAiChanges, isAiProposalFresh, materializeAiPreview, prepareAiCommands, type AiProposal } from "./proposal";

const rectangle: Rectangle = {
  id: "existing", type: "rectangle", x: 10, y: 20,
  width: 100, height: 60, rotation: 0,
  fill: "#ffffff", stroke: "#1E3A5F", strokeWidth: 2,
};

afterEach(() => vi.unstubAllGlobals());

describe("AI proposal preview", () => {
  it("sends the same fitted text geometry shown in the preview", () => {
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({
      measureText: (value: string) => ({ width: value.length * 12 }),
    }) }) });
    const commands = [{ type: "createBoardObject" as const, boardObject: {
      id: "text", type: "text" as const, x: 0, y: 0, width: 10, height: 10,
      rotation: 0, text: "A heading", fontSize: 24, fontFamily: "Arial",
      fontWeight: 400, fill: "#1F2937",
    } }];
    const prepared = prepareAiCommands([], commands);
    const preview = materializeAiPreview([], commands);
    expect(prepared[0]?.type).toBe("createBoardObject");
    if (prepared[0]?.type !== "createBoardObject") return;
    expect(prepared[0].boardObject).toEqual(preview[0]);
    if (prepared[0].boardObject.type === "text") {
      expect(prepared[0].boardObject.width).toBeGreaterThan(10);
    }
  });
  it("describes the actual objects in the preview", () => {
    const proposal: AiProposal = {
      summary: "A small diagram", sourceObjects: [rectangle],
      commands: [
        { type: "createBoardObject", boardObject: { ...rectangle, id: "first" } },
        { type: "createBoardObject", boardObject: { ...rectangle, id: "second" } },
        { type: "updateBoardObject", boardObjectId: rectangle.id, updates: { x: 80 } },
      ],
    };
    expect(describeAiChanges(proposal)).toBe("Created 2 rectangles; Updated 1 existing object");
  });

  it("includes the actual created content in the AI chat description", () => {
    const proposal: AiProposal = {
      summary: "A project plan", sourceObjects: [],
      commands: [{ type: "createBoardObject", boardObject: {
        id: "tree", type: "text", x: 0, y: 0, width: 400, height: 100,
        rotation: 0, text: "Build Portfolio Website\n├── Planning",
        fontSize: 16, fontFamily: "monospace", fontWeight: 400, fill: "#1E3A5F",
      } }],
    };
    expect(describeAiChanges(proposal)).toContain('Content: "Build Portfolio Website ├── Planning"');
  });
  it("shows changes without mutating the committed objects", () => {
    const objects = [structuredClone(rectangle)];
    const proposal: AiProposal = {
      summary: "Move and add a shape",
      sourceObjects: [structuredClone(rectangle)],
      commands: [
        { type: "updateBoardObject", boardObjectId: rectangle.id, updates: { x: 80 } },
        { type: "createBoardObject", boardObject: { ...rectangle, id: "new", x: 220 } },
      ],
    };

    expect(materializeAiPreview(objects, proposal.commands).map(object => "x" in object ? object.x : null)).toEqual([80, 220]);
    expect(objects).toEqual([rectangle]);
    expect(isAiProposalFresh(proposal, objects)).toBe(true);
  });

  it("rejects a preview after a selected object changes", () => {
    const proposal: AiProposal = {
      summary: "Move the shape",
      sourceObjects: [structuredClone(rectangle)],
      commands: [{ type: "updateBoardObject", boardObjectId: rectangle.id, updates: { x: 80 } }],
    };
    expect(isAiProposalFresh(proposal, [{ ...rectangle, fill: "#F97316" }])).toBe(false);
    expect(isAiProposalFresh(proposal, [])).toBe(false);
  });

  it("previews a new background before the selected target", () => {
    const objects = [structuredClone(rectangle)];
    const background = { ...rectangle, id: "background", x: 0 };
    const preview = materializeAiPreview(objects, [{
      type: "createBoardObject", boardObject: background, beforeObjectId: rectangle.id,
    }]);
    expect(preview.map(object => object.id)).toEqual(["background", rectangle.id]);
    expect(objects.map(object => object.id)).toEqual([rectangle.id]);
  });
});
