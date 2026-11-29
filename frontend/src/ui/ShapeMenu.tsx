import { CircleIcon } from "./icons/CircleIcon";
import { LeftArrowIcon } from "./icons/LeftArrowIcon";
import { RectangleIcon } from "./icons/RectangleIcon";
import { StickyNoteIcon } from "./icons/StickyNoteIcon";
import { TextIcon } from "./icons/TextIcon";
import { TriangleIcon } from "./icons/TriangleIcon";
import { ShortcutHint } from "./ShortcutHint";

export type ShapeTool =
  | "rectangle"
  | "triangle"
  | "circle"
  | "arrow"
  | "textbox"
  | "text";
  

type Props = {
  onSelectShape: (tool: ShapeTool) => void;
  showShortcuts?: boolean;
};

export function ShapeMenu({
  onSelectShape,
  showShortcuts = true,
}: Props) {
  return (
    <div className="shape-menu">

      <button
        type="button"
        aria-label="Rectangle"
        data-tooltip="Rectangle"
        className="tool-button"
        onClick={() => onSelectShape("rectangle")}
      >
        <RectangleIcon />
        {showShortcuts && <ShortcutHint shortcut="1" />}
      </button>

      <button
        type="button"
        aria-label="Triangle"
        data-tooltip="Triangle"
        className="tool-button"
        onClick={() => onSelectShape("triangle")}
      >
        <TriangleIcon color="purple" />
        {showShortcuts && <ShortcutHint shortcut="2" />}
      </button>

      <button
        type="button"
        aria-label="Circle"
        data-tooltip="Circle"
        className="tool-button"
        onClick={() => onSelectShape("circle")}
      >
        <CircleIcon />
        {showShortcuts && <ShortcutHint shortcut="3" />}
      </button>

      <button
        type="button"
        aria-label="Arrow"
        data-tooltip="Arrow"
        className="tool-button"
        onClick={() => onSelectShape("arrow")}
      >
        <LeftArrowIcon />
        {showShortcuts && <ShortcutHint shortcut="4" />}
      </button>

      <button
        type="button"
        aria-label="Sticky note"
        data-tooltip="Sticky note"
        className="tool-button"
        onClick={() => onSelectShape("textbox")}
      >
        <StickyNoteIcon />
        {showShortcuts && <ShortcutHint shortcut="5" />}
      </button>

      <button
        type="button"
        aria-label="Text"
        data-tooltip="Text"
        className="tool-button"
        onClick={() => onSelectShape("text")}
      >
        <TextIcon />
        {showShortcuts && <ShortcutHint shortcut="6" />}
      </button>

    </div>
  );
}
