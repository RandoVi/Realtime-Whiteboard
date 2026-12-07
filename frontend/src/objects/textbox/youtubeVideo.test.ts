import { describe, expect, it } from "vitest";
import { getYoutubeVideo } from "./youtubeVideo";
import { findYoutubeVideos, withoutYoutubeVideos } from "@common/youtubeVideo";

describe("getYoutubeVideo", () => {
    it.each([
        "https://www.youtube.com/watch?v=oe2fTSL85jA",
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
        "https://youtu.be/dQw4w9WgXcQ",
        "https://youtube.com/shorts/dQw4w9WgXcQ",
        "https://m.youtube.com/live/dQw4w9WgXcQ",
        "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ])("recognizes %s", value => {
        const id = value.includes("oe2fTSL85jA") ? "oe2fTSL85jA" : "dQw4w9WgXcQ";
        expect(getYoutubeVideo(value)).toEqual({
            id,
            url: `https://www.youtube.com/watch?v=${id}`,
            thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        });
    });

    it.each([
        "Watch https://youtu.be/dQw4w9WgXcQ",
        "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
        "https://youtube.com/watch?v=too-short",
        "javascript:alert(1)",
        "https://youtu.be/dQw4w9WgXcQ extra",
    ])("ignores non-video text %s", value => {
        expect(getYoutubeVideo(value)).toBeNull();
    });
});

it("extracts a YouTube link from mixed preset text without losing its label", () => {
    const text = "Watch this: https://www.youtube.com/watch?v=oe2fTSL85jA.";
    expect(findYoutubeVideos(text).map(video => video.id)).toEqual(["oe2fTSL85jA"]);
    expect(withoutYoutubeVideos(text)).toBe("Watch this:");
});
