// Descarga yt-dlp en bin/yt-dlp para el build de Vercel.
//
// youtube-dl-exec instala la versión de yt-dlp que necesita Python, y las
// funciones de Vercel no lo tienen. Esta es la versión autónoma para Linux
// (trae su propio Python). next.config.mjs la incluye en las funciones.
//
// Solo hace algo en Linux; en Windows/macOS el desarrollo local usa el
// binario de youtube-dl-exec.

import { chmod, mkdir, stat } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";

const URL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux";
const target = path.join(process.cwd(), "bin", "yt-dlp");

if (process.platform !== "linux") {
  console.log("fetch-yt-dlp: no es Linux, se omite.");
  process.exit(0);
}

await mkdir(path.dirname(target), { recursive: true });
const response = await fetch(URL, { redirect: "follow" });
if (!response.ok || !response.body) {
  throw new Error(`fetch-yt-dlp: no se pudo descargar yt-dlp (${response.status}).`);
}
await pipeline(Readable.fromWeb(response.body), createWriteStream(target));
await chmod(target, 0o755);
const { size } = await stat(target);
console.log(`fetch-yt-dlp: ${target} (${(size / 1e6).toFixed(1)} MB)`);
