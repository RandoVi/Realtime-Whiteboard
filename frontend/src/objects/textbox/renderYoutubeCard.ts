import type { CanvasText } from "@common/shapes/CanvasText";
import type { Textbox } from "@common/shapes/Textbox";
import type { Camera } from "../../camera/Camera";
import { getYoutubeThumbnail } from "./youtubeThumbnail";
import type { YoutubeVideo } from "./youtubeVideo";

export function renderYoutubeCard(
    context: CanvasRenderingContext2D,
    object: Textbox | CanvasText,
    camera: Camera,
    video: YoutubeVideo,
) {
    const width = object.width * camera.scale;
    const height = object.height * camera.scale;
    const x = object.x * camera.scale + camera.offsetX;
    const y = object.y * camera.scale + camera.offsetY;
    const thumbnail = getYoutubeThumbnail(video);

    context.save();
    context.translate(x + width / 2, y + height / 2);
    context.rotate(object.rotation);
    context.translate(-width / 2, -height / 2);

    context.beginPath();
    context.roundRect(0, 0, width, height, 8 * camera.scale);
    context.clip();
    context.fillStyle = "#111827";
    context.fillRect(0, 0, width, height);

    if (thumbnail.status === "loaded") {
        const image = thumbnail.image;
        const ratio = Math.min(width / image.naturalWidth, height / image.naturalHeight);
        const imageWidth = image.naturalWidth * ratio;
        const imageHeight = image.naturalHeight * ratio;
        context.drawImage(image, (width - imageWidth) / 2, (height - imageHeight) / 2, imageWidth, imageHeight);
    } else {
        context.fillStyle = "#f9fafb";
        context.font = `${Math.max(11, 14 * camera.scale)}px sans-serif`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(thumbnail.status === "error" ? "Preview unavailable" : "Loading video…", width / 2, height / 2 - 32 * camera.scale);
    }

    const playSize = Math.min(width, height, 64 * camera.scale);
    context.fillStyle = "#ff0033";
    context.beginPath();
    context.roundRect((width - playSize) / 2, (height - playSize * 0.7) / 2, playSize, playSize * 0.7, playSize * 0.13);
    context.fill();
    context.fillStyle = "white";
    context.beginPath();
    context.moveTo(width / 2 - playSize * 0.1, height / 2 - playSize * 0.17);
    context.lineTo(width / 2 - playSize * 0.1, height / 2 + playSize * 0.17);
    context.lineTo(width / 2 + playSize * 0.2, height / 2);
    context.closePath();
    context.fill();

    const footerHeight = Math.min(height * 0.25, 30 * camera.scale);
    context.fillStyle = "rgba(17, 24, 39, 0.88)";
    context.fillRect(0, height - footerHeight, width, footerHeight);
    context.fillStyle = "white";
    context.font = `${Math.max(10, 12 * camera.scale)}px sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText("YouTube · Double-click to watch", width / 2, height - footerHeight / 2, width - 12 * camera.scale);

    if (object.stroke && object.strokeWidth && object.strokeWidth > 0) {
        context.strokeStyle = object.stroke;
        context.lineWidth = object.strokeWidth * camera.scale;
        context.beginPath();
        context.roundRect(0, 0, width, height, 8 * camera.scale);
        context.stroke();
    }

    context.restore();
}
