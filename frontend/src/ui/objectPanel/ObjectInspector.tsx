import { useLayoutEffect, useReducer, type MutableRefObject } from "react";
import type { Editor } from "../../editor/Editor";
import type { BoardObject } from "@common/types";
import type { Interaction } from "../../interaction/Interaction";
import "./ObjectInspector.css";
import { ActionsSection } from "./ActionsSection";
import { PropertySection } from "./PropertySection";
import { getInspectedObject } from "./getInspectedObject";

type Props = {
  objects: BoardObject[];
  selectedObjectId: string;
  interactionRef: MutableRefObject<Interaction>;
  previewRefreshRef: MutableRefObject<(() => void) | null>;
  editor: Editor;
};

export function ObjectInspector({
  objects,
  selectedObjectId,
  interactionRef,
  previewRefreshRef,
  editor,
}: Props) {
  const [, refresh] = useReducer(count => count + 1, 0);

  useLayoutEffect(() => {
    previewRefreshRef.current = refresh;

    return () => {
      if (previewRefreshRef.current === refresh) {
        previewRefreshRef.current = null;
      }
    };
  }, [previewRefreshRef]);

  const object = getInspectedObject(
    objects,
    selectedObjectId,
    interactionRef.current,
  );

  if (!object) {
    return null;
  }

  return (
    <aside className="object-inspector">

      <header className="inspector-header">
        <div>
          <h3>Object</h3>
          <span>{object.type}</span>
        </div>
      </header>

      <PropertySection
        title="Transform"
        section="transform"
        object={object}
        editor={editor}
      />

      <PropertySection
        title="Appearance"
        section="appearance"
        object={object}
        editor={editor}
      />

      <PropertySection
        title="Content"
        section="content"
        object={object}
        editor={editor}
      />

      {object.type === "text" && (
        <section className="inspector-section">
          <h4>Content</h4>
          <div className="inspector-text-preview">{object.text || "Empty text"}</div>
        </section>
      )}

      <PropertySection
        title="Text"
        section="text"
        object={object}
        editor={editor}
      />

      <ActionsSection editor={editor} />

    </aside>
  );
}
