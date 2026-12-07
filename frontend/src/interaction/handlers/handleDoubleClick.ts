import type { Point } from "@common/types";
import type { CanvasInteractionContext } from "../CanvasInteractionContext";

import { getTopObjectAtPoint } from "../../objects/getTopObjectAtPoint";
import { startTextEditing } from "../textEditing/startTextEditing";
import { getYoutubeVideo } from "../../objects/textbox/youtubeVideo";

type Args = {
    world: Point;
    context: CanvasInteractionContext;
    editVideoLink?: boolean;
};

export function handleDoubleClick({
    world,
    context,
    editVideoLink,
}: Args) {

    const {
        document,
    } = context;

    const object = getTopObjectAtPoint(
        document.objectsRef.current,
        world,
    );

    if (!object) {
        return;
    }

    if (
        object.type !== "textbox" &&
        object.type !== "text"
    ) {
        return;
    }

    if (!editVideoLink) {
        const video = getYoutubeVideo(object.text);
        if (video) {
            window.open(video.url, "_blank", "noopener,noreferrer");
            return;
        }
    }

    startTextEditing({
        object,
        context,
    });
}
