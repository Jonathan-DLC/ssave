import { describe, it, expect } from "vitest";
import { contentDisposition, filenameFromContentDisposition, isFormat, isTwitterVideoUrl } from "@/lib/platform";
import { syndicationToken } from "@/lib/twitter";

describe("isTwitterVideoUrl", () => {
  it("accepts https URLs from the X video CDN", () => {
    expect(isTwitterVideoUrl("https://video.twimg.com/ext_tw_video/1/pu/vid/avc1/720x1280/a.mp4?tag=12")).toBe(true);
  });

  it("rejects any other host or protocol", () => {
    expect(isTwitterVideoUrl("http://video.twimg.com/a.mp4")).toBe(false);
    expect(isTwitterVideoUrl("https://video.twimg.com.evil.com/a.mp4")).toBe(false);
    expect(isTwitterVideoUrl("https://evil.com/video.twimg.com/a.mp4")).toBe(false);
    expect(isTwitterVideoUrl("http://169.254.169.254/latest/meta-data/")).toBe(false);
    expect(isTwitterVideoUrl("http://localhost:3000/api/info")).toBe(false);
    expect(isTwitterVideoUrl("file:///etc/passwd")).toBe(false);
    expect(isTwitterVideoUrl("not a url")).toBe(false);
  });
});

describe("isFormat", () => {
  it("only allows mp4 and mp3", () => {
    expect(isFormat("mp4")).toBe(true);
    expect(isFormat("mp3")).toBe(true);
    expect(isFormat("exe")).toBe(false);
    expect(isFormat('mp4"\r\nSet-Cookie: x=1')).toBe(false);
    expect(isFormat(undefined)).toBe(false);
  });
});

describe("contentDisposition", () => {
  it("keeps the readable name (no %20) through a round trip", () => {
    const header = contentDisposition("Canción_de_prueba (en vivo)", "mp3");
    expect(filenameFromContentDisposition(header)).toBe("Canción_de_prueba (en vivo).mp3");
  });

  it("produces an ASCII-only header value", () => {
    const header = contentDisposition("Ñandú_ñoño", "mp4");
    expect(/^[\x20-\x7e]*$/.test(header)).toBe(true);
    expect(header).toContain('filename="Nandu_nono.mp4"');
  });

  it("falls back to the plain filename", () => {
    expect(filenameFromContentDisposition('attachment; filename="video.mp4"')).toBe("video.mp4");
    expect(filenameFromContentDisposition(null)).toBe(null);
  });
});

describe("syndicationToken", () => {
  it("derives a non-trivial token from the tweet id", () => {
    const token = syndicationToken("1683920951807971329");
    expect(token).toMatch(/^[a-z0-9]+$/);
    expect(token).not.toBe("0");
  });
});
