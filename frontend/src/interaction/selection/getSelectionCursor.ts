import type { ResizeHandle } from "../../types/selection"

export function getSelectionCursor(
  handle: ResizeHandle | null,
  rotation = 0,
): string {
  if (!handle) {
    return 'default';
  }

  const baseAngle =
    handle === 'w' || handle === 'e' ? 0 :
    handle === 'n' || handle === 's' ? Math.PI / 2 :
    handle === 'nw' || handle === 'se' ? Math.PI / 4 :
    -Math.PI / 4;
  const normalized = ((baseAngle + rotation) % Math.PI + Math.PI) % Math.PI;
  const direction = Math.round(normalized / (Math.PI / 4)) % 4;

  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][direction];
}
