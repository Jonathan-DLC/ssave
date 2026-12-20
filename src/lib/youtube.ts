import { spawn } from "child_process";
import path from "path";
import os from "os";
import { existsSync, readFileSync, rmSync, writeFileSync } from "fs";
import { ffmpegPath } from "@/lib/ffmpeg";

// Ruta al binario de yt-dlp, en este orden:
// 1. YTDLP_PATH (p. ej. en Docker/Render).
// 2. bin/yt-dlp: la versión autónoma que descarga el build de Vercel
//    (scripts/fetch-yt-dlp.mjs), que trae su propio Python.
// 3. El que descarga youtube-dl-exec al instalar (desarrollo local).
const binaryName = os.platform() === "win32" ? "yt-dlp.exe" : "yt-dlp";
const bundledBinary = path.join(process.cwd(), "bin", "yt-dlp");
const binaryPath =
  process.env.YTDLP_PATH ||
  (os.platform() !== "win32" && existsSync(bundledBinary)
    ? bundledBinary
    : path.join(process.cwd(), "node_modules", "youtube-dl-exec", "bin", binaryName));

/**
 * Opciones de red opcionales para yt-dlp, por variables de entorno:
 * - YTDLP_PROXY: proxy para las peticiones a YouTube.
 * - YTDLP_COOKIES_FILE: ruta a un cookies.txt (formato Netscape), p. ej. un
 *   "Secret File" de Render en /etc/secrets/cookies.txt. Útil cuando YouTube
 *   bloquea la IP del servidor (errores 429/403, "confirm you're not a bot").
 * - YTDLP_COOKIES: alternativa con el contenido del cookies.txt en la variable.
 *
 * Las cookies se copian a un archivo temporal porque yt-dlp las reescribe al
 * terminar y los Secret Files de Render son de solo lectura.
 */
let cookiesFile: string | null | undefined;
function resolveCookiesFile(): string | null {
  let contents: string | null = null;
  const sourcePath = process.env.YTDLP_COOKIES_FILE;
  if (sourcePath && existsSync(sourcePath)) {
    try {
      contents = readFileSync(sourcePath, "utf8");
    } catch (err) {
      console.error(`yt-dlp: no se pudo leer ${sourcePath}:`, err instanceof Error ? err.message : err);
    }
  } else if (process.env.YTDLP_COOKIES?.trim()) {
    contents = process.env.YTDLP_COOKIES.replace(/\\n/g, "\n");
  }
  if (!contents?.trim()) return null;
  const target = path.join(os.tmpdir(), "ssave-yt-cookies.txt");
  writeFileSync(target, contents, { mode: 0o600 });
  return target;
}

function networkFlags(): string[] {
  const flags: string[] = [];
  if (process.env.YTDLP_PROXY) flags.push("--proxy", process.env.YTDLP_PROXY);
  if (cookiesFile === undefined) {
    cookiesFile = resolveCookiesFile();
    console.log(cookiesFile ? "yt-dlp: usando cookies de YouTube." : "yt-dlp: sin cookies de YouTube.");
  }
  if (cookiesFile) flags.push("--cookies", cookiesFile);
  return flags;
}

export interface YouTubeFormat {
  format_id: string;
  ext: string;
  resolution: string;
  vcodec: string;
  acodec: string;
  width?: number;
  height?: number;
  url?: string;
}

export interface VideoInfo {
  title: string;
  formats: YouTubeFormat[];
  /** JSON completo de yt-dlp (--dump-json), reutilizable con --load-info-json. */
  rawJson: string;
}

/**
 * Construye los argumentos de yt-dlp. La URL va siempre después de `--`
 * para que nunca pueda interpretarse como una opción (p. ej. `--exec`).
 */
function ytDlpArgs(flags: string[], url: string): string[] {
  // Sin --no-warnings: las advertencias van a stderr y solo se registran si
  // yt-dlp falla, que es justo cuando hacen falta para diagnosticar.
  return [...flags, ...networkFlags(), ...extraArgs(), "--", url];
}

/**
 * YTDLP_EXTRA_ARGS: argumentos adicionales para yt-dlp separados por espacios
 * (p. ej. "--js-runtimes node" en Docker para resolver los desafíos de YouTube).
 */
function extraArgs(): string[] {
  return (process.env.YTDLP_EXTRA_ARGS || "").split(/\s+/).filter(Boolean);
}

/** Ejecuta yt-dlp sin shell y devuelve stdout; lanza error si termina mal. */
export function runYtDlp(flags: string[], url: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(binaryPath, ytDlpArgs(flags, url), { shell: false });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    proc.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    proc.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) {
        resolve(Buffer.concat(stdout).toString("utf8"));
      } else {
        reject(new Error(`yt-dlp terminó con código ${code}: ${Buffer.concat(stderr).toString("utf8").trim()}`));
      }
    });
  });
}

/*
 * Cache de información de videos.
 *
 * Lo lento de YouTube es la extracción (descargar la página, resolver los
 * desafíos de JavaScript), no la descarga en sí. La app pide la información
 * al pegar el enlace (/api/info) y otra vez al descargar (/api/convert), así
 * que se guarda unos minutos y se reutiliza. Las URLs directas de YouTube
 * duran horas, así que 15 minutos es seguro.
 */
const INFO_TTL_MS = 15 * 60 * 1000;
const INFO_CACHE_MAX = 20;
const infoCache = new Map<string, { info: VideoInfo; expires: number }>();
const infoInFlight = new Map<string, Promise<VideoInfo>>();

function cacheKey(url: string): string {
  return url.trim();
}

async function fetchYouTubeInfo(url: string): Promise<VideoInfo> {
  const rawJson = await runYtDlp(["--dump-json", "--no-playlist"], url);
  const data = JSON.parse(rawJson);
  return {
    title: data.title || "youtube_video",
    formats: data.formats || [],
    rawJson,
  };
}

/**
 * Obtiene la información de un video (título, formatos y URLs directas),
 * desde la cache si es reciente. Si ya hay una petición en curso para el
 * mismo enlace, se comparte en vez de lanzar otro yt-dlp.
 */
export async function getYouTubeInfo(url: string): Promise<VideoInfo> {
  const key = cacheKey(url);
  const cached = infoCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.info;

  const pending = infoInFlight.get(key);
  if (pending) return pending;

  const promise = fetchYouTubeInfo(url)
    .then((info) => {
      infoCache.delete(key);
      infoCache.set(key, { info, expires: Date.now() + INFO_TTL_MS });
      // Mantener la cache acotada: se descarta la entrada más antigua.
      while (infoCache.size > INFO_CACHE_MAX) {
        const oldest = infoCache.keys().next().value;
        if (oldest === undefined) break;
        infoCache.delete(oldest);
      }
      return info;
    })
    .finally(() => infoInFlight.delete(key));
  infoInFlight.set(key, promise);
  return promise;
}

interface AudioCandidate {
  url?: string;
  vcodec?: string;
  acodec?: string;
  ext?: string;
  abr?: number;
  protocol?: string;
}

/** Elige la mejor pista de audio: solo audio, por HTTPS, m4a primero y luego mayor bitrate. */
export function pickBestAudio(formats: AudioCandidate[]): string | null {
  const audioOnly = formats.filter(
    (f) => f.url && f.vcodec === "none" && f.acodec && f.acodec !== "none"
  );
  const rank = (f: AudioCandidate) =>
    (f.protocol?.startsWith("https") ? 2_000_000 : 0) + (f.ext === "m4a" ? 1_000_000 : 0) + (f.abr || 0);
  const best = [...audioOnly].sort((a, b) => rank(b) - rank(a))[0];
  return best?.url ?? null;
}

/**
 * Título + URL directa del mejor audio. Usa la cache: si el enlace ya se
 * consultó, no hace falta ejecutar yt-dlp.
 */
export async function getYouTubeAudio(url: string): Promise<{ title: string; audioUrl: string }> {
  const info = await getYouTubeInfo(url);
  const audioUrl = pickBestAudio(info.formats as AudioCandidate[]);
  if (!audioUrl) throw new Error("No se encontró una pista de audio en el video.");
  return { title: info.title, audioUrl };
}

/** Un format_id de yt-dlp: solo letras, números y guiones. */
function isValidFormatId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,32}$/.test(id);
}

/**
 * Transmite un video de YouTube (video + mejor audio) como ReadableStream MP4.
 *
 * Al escribir en stdout, yt-dlp une las pistas en MPEG-TS, no en MP4. Por eso
 * su salida pasa por ffmpeg, que la reempaqueta (sin recodificar) en un MP4
 * fragmentado, el único MP4 que se puede generar sin un archivo temporal.
 *
 * Si se pasa `info` (de getYouTubeInfo), yt-dlp la carga con
 * --load-info-json y empieza a descargar de inmediato, sin volver a extraer.
 *
 * Si yt-dlp o ffmpeg fallan, el stream termina con error en vez de entregar
 * un archivo vacío o cortado como si fuera válido.
 */
export function streamYouTubeVideo(url: string, qualityId?: string, info?: VideoInfo): ReadableStream<Uint8Array> {
  const formatStr =
    // Solo audio m4a (AAC): es el que cabe en MP4 con el ffmpeg incluido.
    qualityId && isValidFormatId(qualityId) ? `${qualityId}+bestaudio[ext=m4a]/best[ext=mp4]/best` : "best[ext=mp4]/best";

  const downloadFlags = ["--ffmpeg-location", ffmpegPath, "-f", formatStr, "-o", "-"];
  let infoFile: string | null = null;
  let args: string[];
  if (info) {
    infoFile = path.join(os.tmpdir(), `ssave-info-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(infoFile, info.rawJson, { mode: 0o600 });
    args = [...downloadFlags, ...networkFlags(), ...extraArgs(), "--load-info-json", infoFile];
  } else {
    args = ytDlpArgs(["--no-playlist", ...downloadFlags], url);
  }

  const ytDlp = spawn(binaryPath, args, { shell: false });
  ytDlp.on("close", () => {
    if (infoFile) rmSync(infoFile, { force: true });
  });
  const remux = spawn(
    ffmpegPath,
    [
      "-hide_banner", "-loglevel", "error",
      "-i", "pipe:0",
      "-map", "0:v:0?", "-map", "0:a:0?",
      "-c", "copy",
      // El AAC dentro de MPEG-TS viene con cabeceras ADTS; MP4 no las admite.
      "-bsf:a", "aac_adtstoasc",
      "-movflags", "frag_keyframe+empty_moov+default_base_moof",
      "-f", "mp4", "pipe:1",
    ],
    { shell: false }
  );

  ytDlp.stdout.pipe(remux.stdin);
  // Si ffmpeg se cierra antes de tiempo, escribir en su stdin da EPIPE: el
  // error real lo reporta el "close" de ffmpeg.
  remux.stdin.on("error", () => {});

  const ytDlpErr: Buffer[] = [];
  const remuxErr: Buffer[] = [];
  ytDlp.stderr.on("data", (chunk: Buffer) => ytDlpErr.push(chunk));
  remux.stderr.on("data", (chunk: Buffer) => remuxErr.push(chunk));

  let ytDlpCode: number | null | undefined;
  let finished = false;

  const killAll = () => {
    ytDlp.kill();
    remux.kill();
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const fail = (err: Error) => {
        if (finished) return;
        finished = true;
        console.error(err.message);
        killAll();
        controller.error(err);
      };

      remux.stdout.on("data", (chunk: Buffer) => {
        if (!finished) controller.enqueue(new Uint8Array(chunk));
      });

      ytDlp.on("error", (err) => fail(new Error(`No se pudo iniciar yt-dlp: ${err.message}`)));
      remux.on("error", (err) => fail(new Error(`No se pudo iniciar ffmpeg: ${err.message}`)));

      ytDlp.on("close", (code) => {
        ytDlpCode = code;
        if (code !== 0) {
          fail(new Error(`yt-dlp terminó con código ${code}: ${Buffer.concat(ytDlpErr).toString("utf8").trim()}`));
        }
      });

      remux.on("close", (code) => {
        if (code !== 0) {
          fail(new Error(`ffmpeg terminó con código ${code}: ${Buffer.concat(remuxErr).toString("utf8").trim()}`));
          return;
        }
        // ffmpeg solo termina bien después de que yt-dlp cierre su salida;
        // aun así, confirmamos que yt-dlp no haya fallado.
        const finish = () => {
          if (finished) return;
          if (ytDlpCode === 0) {
            finished = true;
            controller.close();
          } else {
            fail(new Error(`yt-dlp terminó con código ${ytDlpCode}`));
          }
        };
        if (ytDlpCode === undefined) ytDlp.once("close", finish);
        else finish();
      });
    },
    cancel() {
      finished = true;
      killAll();
    },
  });
}

/**
 * Limpia un nombre de archivo para que sea seguro en descargas.
 */
export function sanitizeFilename(name: string): string {
  const clean = name
    .replace(/[^\w\s\-_.()áéíóúñü]/gi, "")
    .replace(/\s+/g, "_")
    .substring(0, 100);
  return clean || "video";
}
