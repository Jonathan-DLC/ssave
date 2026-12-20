import { describe, it, expect, vi } from "vitest";

// youtube.ts importa ffmpeg.ts, que configura fluent-ffmpeg al cargarse.
vi.mock("@/lib/ffmpeg", () => ({ ffmpegPath: "ffmpeg" }));

import { pickBestAudio } from "@/lib/youtube";

describe("pickBestAudio", () => {
  it("prefers https m4a audio-only with the highest bitrate", () => {
    const url = pickBestAudio([
      { url: "opus", vcodec: "none", acodec: "opus", ext: "webm", abr: 160, protocol: "https" },
      { url: "m4a-low", vcodec: "none", acodec: "mp4a.40.5", ext: "m4a", abr: 49, protocol: "https" },
      { url: "m4a-high", vcodec: "none", acodec: "mp4a.40.2", ext: "m4a", abr: 130, protocol: "https" },
      { url: "video", vcodec: "avc1", acodec: "none", ext: "mp4", protocol: "https" },
    ]);
    expect(url).toBe("m4a-high");
  });

  it("prefers https over HLS (m3u8) audio", () => {
    const url = pickBestAudio([
      { url: "hls", vcodec: "none", acodec: "mp4a.40.2", ext: "m4a", abr: 256, protocol: "m3u8_native" },
      { url: "https", vcodec: "none", acodec: "opus", ext: "webm", abr: 50, protocol: "https" },
    ]);
    expect(url).toBe("https");
  });

  it("returns null when there is no audio-only format", () => {
    expect(pickBestAudio([{ url: "v", vcodec: "avc1", acodec: "mp4a", ext: "mp4" }])).toBe(null);
    expect(pickBestAudio([])).toBe(null);
  });
});
