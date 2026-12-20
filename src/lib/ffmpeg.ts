import path from "path";
import os from "os";
import { PassThrough } from "stream";
import { existsSync } from "fs";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ffmpeg = require("fluent-ffmpeg");

// Ruta al binario de ffmpeg: FFMPEG_PATH (p. ej. el ffmpeg del sistema en
// Docker/Render) o, si no está definida, el instalado por @ffmpeg-installer.
const platformMap: Record<string, string> = {
  win32: "win32-x64",
  darwin: process.arch === "arm64" ? "darwin-arm64" : "darwin-x64",
  linux: process.arch === "arm64" ? "linux-arm64" : process.arch === "ia32" ? "linux-ia32" : "linux-x64",
};

const platformFolder = platformMap[os.platform()] || "win32-x64";
const binaryName = os.platform() === "win32" ? "ffmpeg.exe" : "ffmpeg";
export const ffmpegPath =
  process.env.FFMPEG_PATH ||
  path.join(process.cwd(), "node_modules", "@ffmpeg-installer", platformFolder, binaryName);

ffmpeg.setFfmpegPath(ffmpegPath);

/** true si el binario de ffmpeg está disponible en este servidor. */
export function isFfmpegAvailable(): boolean {
  return existsSync(ffmpegPath);
}

/**
 * Transcodifica una URL de audio/video a MP3 y lo entrega como ReadableStream.
 * Si ffmpeg falla, el stream termina con error (no con un archivo vacío).
 */
export function transcodeToMp3Stream(inputUrl: string): ReadableStream<Uint8Array> {
  const passThrough = new PassThrough();

  const command = ffmpeg(inputUrl)
    .noVideo()
    .audioCodec("libmp3lame")
    .format("mp3")
    .on("error", (err: Error) => {
      console.error("FFmpeg error:", err.message);
      passThrough.destroy(err);
    });

  command.pipe(passThrough, { end: true });

  let done = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      passThrough.on("data", (chunk: Buffer) => {
        if (!done) controller.enqueue(new Uint8Array(chunk));
      });
      passThrough.on("end", () => {
        if (done) return;
        done = true;
        controller.close();
      });
      passThrough.on("error", (err: Error) => {
        if (done) return;
        done = true;
        controller.error(err);
      });
    },
    cancel() {
      done = true;
      command.kill("SIGKILL");
      passThrough.destroy();
    },
  });
}
