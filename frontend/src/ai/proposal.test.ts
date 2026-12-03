import { describe, expect, it } from "vitest";
import type { Rectangle } from "@common/shapes";
import { isAiProposalFresh, materializeAiPreview, type AiProposal } from "./proposal";

const rectangle: Rectangle = {
  id: "existing", type: "rectangle", x: 10, y: 20,
  width: 100, height: 60, rotation: 0,
  fill: "#ffffff", stroke: "#1E3A5F", strokeWidth: 2,
};

describe("AI proposal preview", () => {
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
