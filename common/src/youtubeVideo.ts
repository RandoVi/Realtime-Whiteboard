export type YoutubeVideo = {
    id: string;
    url: string;
    thumbnailUrl: string;
};

const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;

export function getYoutubeVideo(text: string): YoutubeVideo | null {
    const value = text.trim();
    if (!value || /\s/.test(value)) return null;

    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return null;
    }

    if (url.protocol !== "https:" && url.protocol !== "http:") return null;

    const host = url.hostname.toLowerCase();
    const parts = url.pathname.split("/").filter(Boolean);
    let id: string | null = null;

    if (host === "youtu.be" || host === "www.youtu.be") {
        if (parts.length === 1) id = parts[0] ?? null;
    } else if (["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"].includes(host)) {
        if (parts[0] === "watch" && parts.length === 1) id = url.searchParams.get("v");
        if (["shorts", "live", "embed"].includes(parts[0] ?? "") && parts.length === 2) id = parts[1] ?? null;
    }

    if (!id || !VIDEO_ID.test(id)) return null;
    return {
        id,
        url: `https://www.youtube.com/watch?v=${id}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    };
}

export function findYoutubeVideos(text: string): YoutubeVideo[] {
    const videos: YoutubeVideo[] = [];
    for (const match of text.matchAll(/https?:\/\/[^\s<>"']+/g)) {
        const candidate = match[0].replace(/[.,;:!?)}\]]+$/, "");
        const video = getYoutubeVideo(candidate);
        if (video) videos.push(video);
    }
    return videos;
}

export function withoutYoutubeVideos(text: string): string {
    return text.replace(/https?:\/\/[^\s<>"']+/g, candidate => {
        const url = candidate.replace(/[.,;:!?)}\]]+$/, "");
        return getYoutubeVideo(url) ? "" : candidate;
    }).replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").trim();
}
