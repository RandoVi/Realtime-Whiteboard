import { useEffect, useLayoutEffect, useReducer, useState, type MutableRefObject } from "react";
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
  const [imageSource, setImageSource] = useState<{ url: string; width: number; height: number } | null>(null);
  const imageUrl = object?.type === 'image' ? object.url : null;
  useEffect(() => {
    if (!imageUrl) return;
    const image = new Image();
    image.onload = () => setImageSource({ url: imageUrl, width: image.naturalWidth,
      height: image.naturalHeight });
    image.src = imageUrl;
    return () => { image.onload = null; };
  }, [imageUrl]);

  if (!object) {
    return null;
  }
  const nativeScale = imageSource ? Math.min(1, 10000 / imageSource.width,
    10000 / imageSource.height) : 1;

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
      {object.type === 'image' && imageSource?.url === object.url && (
        <section className="inspector-section">
          <h4>Image resolution</h4>
          <div className="inspector-image-source">Original: {imageSource.width} × {imageSource.height} px</div>
          {(object.width > imageSource.width || object.height > imageSource.height) &&
            <div className="inspector-image-source">This image exceeds its original size. A larger source will look sharper.</div>}
          <button type="button" className="inspector-image-original" onClick={() => editor.execute({
            type: 'updateBoardObject', boardObjectId: object.id,
            updates: {
              x: object.x + (object.width - imageSource.width * nativeScale) / 2,
              y: object.y + (object.height - imageSource.height * nativeScale) / 2,
              width: imageSource.width * nativeScale,
              height: imageSource.height * nativeScale,
            },
          })}>Use original size</button>
        </section>
      )}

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
