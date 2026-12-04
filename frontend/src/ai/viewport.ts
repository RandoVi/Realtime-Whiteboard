import type { BoardObject } from "@common/types";
import type { Camera } from "../camera/Camera";
import { clampZoom } from "../camera/Camera";
import { getObjectHandler } from "../objects/registry/getObjectHandler";
import { materializeAiPreview, type AiProposal } from "./proposal";

export type BoardRegion = { x: number; y: number; width: number; height: number };

function objectRegion(object: BoardObject): BoardRegion | null {
  const bounds = getObjectHandler(object).getBounds?.(object);
  if (!bounds) return null;
  const angle = "rotation" in object && typeof object.rotation === "number" ? object.rotation : 0;
  const cosine = Math.abs(Math.cos(angle));
  const sine = Math.abs(Math.sin(angle));
  const width = bounds.width * cosine + bounds.height * sine;
  const height = bounds.width * sine + bounds.height * cosine;
  return { x: bounds.center.x - width / 2, y: bounds.center.y - height / 2, width, height };
}

function unionRegions(regions: BoardRegion[]): BoardRegion | null {
  if (regions.length === 0) return null;
  const x = Math.min(...regions.map(region => region.x));
  const y = Math.min(...regions.map(region => region.y));
  const right = Math.max(...regions.map(region => region.x + region.width));
  const bottom = Math.max(...regions.map(region => region.y + region.height));
  return { x, y, width: right - x, height: bottom - y };
}

export function planAiRegion(visible: BoardRegion, selected: BoardObject[], instruction = ""): BoardRegion {
  const selection = unionRegions(selected.flatMap(object => {
    const region = objectRegion(object);
    return region ? [region] : [];
  }));
  const centerX = selection ? selection.x + selection.width / 2 : visible.x + visible.width / 2;
  const centerY = selection ? selection.y + selection.height / 2 : visible.y + visible.height / 2;
  const mindmap = /\b(?:mind[\s-]?maps?|concept[\s-]?maps?)\b/i.test(instruction);
  const branchCount = Number(instruction.match(/\b(\d{1,2})\s+(?:main\s+)?branches?\b/i)?.[1] ?? 0);
  const detailedMindmap = mindmap && (branchCount > 8 ||
    /\b(?:detailed|comprehensive|extensive|large|expansive|characteristics|sub[\s-]?branches?)\b/i.test(instruction));
  const binaryTree = /\bbinary\b.*\btree\b/i.test(instruction);
  const familyTree = /\bfamily\s+tree\b/i.test(instruction);
  const extensiveFamily = familyTree && /\b(?:extensive|multi[ -]?generational|detailed|large|fully expand)\b/i.test(instruction);
  const hierarchy = !binaryTree && /\b(?:hierarch(?:y|ical)|tree)\b/i.test(instruction);
  const graph = /\b(?:flowchart|diagram|graph)\b/i.test(instruction);
  const requestedCount = Number(instruction.match(/\b(\d{1,2})\s*[- ]?\s*(?:days?|stops?|places?|locations?|events?|rows?)\b/i)?.[1] ?? 0);
  const longPlan = requestedCount >= 13 &&
    /\b(?:travel|trip|itinerary|route|timeline|table|plan)\b/i.test(instruction);
  const longPlanHeight = Math.max(3500, requestedCount * 220 + 400);
  const width = Math.min(100_000,
    Math.max(binaryTree ? 7000 : extensiveFamily ? 12_000 : familyTree ? 5000 : detailedMindmap ? 8000 : hierarchy ? 12_000
        : graph ? 6000 : longPlan ? requestedCount > 20 ? 4500 : 3200
        : mindmap ? 4200 : 2000,
      Math.min(visible.width, detailedMindmap ? 8000 : mindmap ? 5000 : 3200),
      (selection?.width ?? 0) + 360));
  const height = Math.min(100_000,
    Math.max(binaryTree ? 2500 : extensiveFamily ? 6000 : familyTree ? 2600 : detailedMindmap ? 26_000 : hierarchy ? 6000
        : graph ? 4000 : longPlan ? longPlanHeight : mindmap ? 3600 : 1200,
      Math.min(visible.height, detailedMindmap ? 18_000 : mindmap ? 4200 : 1800),
      (selection?.height ?? 0) + 360));
  return { x: centerX - width / 2, y: centerY - height / 2, width, height };
}

export function getAiChangeRegion(proposal: AiProposal, current: BoardObject[]): BoardRegion | null {
  const changedIds = new Set(proposal.commands.flatMap(command => {
    if (command.type === "createBoardObject") return [command.boardObject.id];
    if (command.type === "updateBoardObject") return [command.boardObjectId];
    return [];
  }));
  const preview = materializeAiPreview(current, proposal.commands);
  return unionRegions(preview.flatMap(object => {
    if (!changedIds.has(object.id)) return [];
    const region = objectRegion(object);
    return region ? [region] : [];
  }));
}

function previewArea(screen: { width: number; height: number }) {
  const margin = 32;
  const rightInset = screen.width >= 900 ? 400 : 0;
  const availableWidth = Math.max(160, screen.width - rightInset - margin * 2);
  const availableHeight = Math.max(160, screen.height - margin * 2);
  return { x: margin, y: margin, width: availableWidth, height: availableHeight };
}

export function isAiRegionVisible(region: BoardRegion, camera: Camera,
  screen: { width: number; height: number }): boolean {
  const area = previewArea(screen);
  const left = region.x * camera.scale + camera.offsetX;
  const top = region.y * camera.scale + camera.offsetY;
  const right = (region.x + region.width) * camera.scale + camera.offsetX;
  const bottom = (region.y + region.height) * camera.scale + camera.offsetY;
  return left >= area.x && top >= area.y &&
    right <= area.x + area.width && bottom <= area.y + area.height;
}

export function fitCameraToAiRegion(region: BoardRegion,
  screen: { width: number; height: number }): Camera {
  const area = previewArea(screen);
  const scale = clampZoom(Math.min(1.25,
    area.width / Math.max(1, region.width), area.height / Math.max(1, region.height)));
  const centerX = area.x + area.width / 2;
  const centerY = area.y + area.height / 2;
  return {
    scale,
    offsetX: centerX - (region.x + region.width / 2) * scale,
    offsetY: centerY - (region.y + region.height / 2) * scale,
  };
}
