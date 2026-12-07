import type { YoutubeVideo } from "./youtubeVideo";

type Thumbnail = { image: HTMLImageElement; status: "loading" | "loaded" | "error" };
const thumbnails = new Map<string, Thumbnail>();
const listeners = new Set<() => void>();

export function subscribeToYoutubeThumbnails(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function getYoutubeThumbnail(video: YoutubeVideo): Thumbnail {
    const cached = thumbnails.get(video.id);
    if (cached) return cached;

    const image = new Image();
    const entry: Thumbnail = { image, status: "loading" };
    thumbnails.set(video.id, entry);
    image.onload = () => {
        entry.status = "loaded";
        listeners.forEach(listener => listener());
    };
    image.onerror = () => {
        entry.status = "error";
        listeners.forEach(listener => listener());
    };
    image.src = video.thumbnailUrl;
    return entry;
}
