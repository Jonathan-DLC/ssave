import { describe, it, expect, vi } from "vitest";

// twitter.ts importa youtube.ts, que importa ffmpeg.ts (configura fluent-ffmpeg al cargarse).
vi.mock("@/lib/ffmpeg", () => ({ ffmpegPath: "ffmpeg" }));

import { variantsFromYtDlp } from "@/lib/twitter";

const base = "https://video.twimg.com/amplify_video/1/vid/avc1";

describe("variantsFromYtDlp", () => {
  it("keeps only progressive https MP4 on video.twimg.com, best first", () => {
    const variants = variantsFromYtDlp([
      { url: `${base}/480x270/a.mp4`, protocol: "https", ext: "mp4", width: 480, height: 270, tbr: 256 },
      { url: `${base}/1280x720/b.mp4`, protocol: "https", ext: "mp4", width: 1280, height: 720, tbr: 2176 },
      { url: "https://video.twimg.com/amplify_video/1/pl/avc1/1280x720/c.m3u8", protocol: "m3u8_native", ext: "mp4", tbr: 746 },
      { url: "https://evil.example.com/x.mp4", protocol: "https", ext: "mp4", width: 1920, height: 1080, tbr: 9999 },
    ]);
    expect(variants).toEqual([
      { url: `${base}/1280x720/b.mp4`, bitrate: 2176000, resolution: "1280x720" },
      { url: `${base}/480x270/a.mp4`, bitrate: 256000, resolution: "480x270" },
    ]);
  });

  it("falls back to the resolution in the URL", () => {
    const [variant] = variantsFromYtDlp([{ url: `${base}/320x568/d.mp4`, protocol: "https", ext: "mp4" }]);
    expect(variant.resolution).toBe("320x568");
  });

  it("returns an empty list when there is no video", () => {
    expect(variantsFromYtDlp([])).toEqual([]);
  });
});
