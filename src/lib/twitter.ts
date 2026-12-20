/**
 * Obtiene los videos (MP4 directos) de un post de X/Twitter.
 *
 * Método principal: yt-dlp, que usa la misma API que la web de X.
 * Respaldo: la API pública de syndication (la de los embeds). X empezó a
 * rechazarla con 403 para clientes que no son su propio embed, pero se
 * mantiene por si vuelve a responder.
 */

import { isTwitterVideoUrl } from "@/lib/platform";
import { runYtDlp } from "@/lib/youtube";

export interface TwitterVideoVariant {
  url: string;
  bitrate: number;
  resolution: string;
}

export interface TwitterVideoInfo {
  title: string;
  videoUrl: string | null;
  variants: TwitterVideoVariant[];
}

/** Formato tal como lo devuelve yt-dlp (solo los campos que se usan). */
export interface YtDlpTwitterFormat {
  url?: string;
  protocol?: string;
  ext?: string;
  width?: number;
  height?: number;
  tbr?: number;
}

/**
 * Convierte los formatos de yt-dlp en variantes descargables: solo los MP4
 * progresivos (video + audio en un archivo) servidos desde video.twimg.com.
 * Los HLS (m3u8) se descartan porque no se pueden reenviar tal cual.
 */
export function variantsFromYtDlp(formats: YtDlpTwitterFormat[]): TwitterVideoVariant[] {
  return formats
    .filter(
      (f): f is YtDlpTwitterFormat & { url: string } =>
        typeof f.url === "string" &&
        f.protocol === "https" &&
        f.ext === "mp4" &&
        isTwitterVideoUrl(f.url)
    )
    .map((f) => ({
      url: f.url,
      bitrate: Math.round((f.tbr || 0) * 1000),
      resolution: f.width && f.height ? `${f.width}x${f.height}` : resolutionFromUrl(f.url),
    }))
    .sort((a, b) => b.bitrate - a.bitrate);
}

/** Resolución desde una URL como .../vid/avc1/480x852/... */
function resolutionFromUrl(url: string): string {
  return url.match(/\/(\d+x\d+)\//)?.[1] ?? "Default";
}

function tweetIdFromUrl(statusUrl: string): string {
  const match = statusUrl.match(/status\/(\d+)/);
  if (!match) throw new Error("No se pudo extraer el ID del tweet de la URL proporcionada.");
  return match[1];
}

async function fromYtDlp(statusUrl: string, tweetId: string): Promise<TwitterVideoInfo> {
  const data = JSON.parse(await runYtDlp(["--dump-json", "--no-playlist"], statusUrl));
  const variants = variantsFromYtDlp(Array.isArray(data.formats) ? data.formats : []);
  const text: string = data.description || data.title || `Tweet ${tweetId}`;
  return { title: text.substring(0, 100), videoUrl: variants[0]?.url ?? null, variants };
}

/**
 * Token que exige la API de syndication: se deriva del ID del tweet.
 * Con `token=0` la API rechaza muchas peticiones.
 */
export function syndicationToken(tweetId: string): string {
  return ((Number(tweetId) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");
}

async function fromSyndication(tweetId: string): Promise<TwitterVideoInfo> {
  const apiUrl = `https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&lang=es&token=${syndicationToken(tweetId)}`;
  const response = await fetch(apiUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    },
  });
  if (!response.ok) throw new Error(`Error al obtener datos del tweet: ${response.status}`);

  const data = await response.json();
  let variants: TwitterVideoVariant[] = [];
  if (Array.isArray(data.mediaDetails)) {
    for (const media of data.mediaDetails) {
      if (media.type === "video" && media.video_info?.variants) {
        variants = media.video_info.variants
          .filter(
            (v: { content_type: string; url: string }) => v.content_type === "video/mp4" && isTwitterVideoUrl(v.url)
          )
          .map((v: { url: string; bitrate?: number }) => ({
            url: v.url,
            bitrate: v.bitrate || 0,
            resolution: resolutionFromUrl(v.url),
          }))
          .sort((a: TwitterVideoVariant, b: TwitterVideoVariant) => b.bitrate - a.bitrate);
        if (variants.length > 0) break;
      }
    }
  }
  const text: string = data.text || `Tweet ${tweetId}`;
  return { title: text.substring(0, 100), videoUrl: variants[0]?.url ?? null, variants };
}

/*
 * Cache corta: la app pide la info al pegar el enlace (/api/info) y otra vez
 * al descargar (/api/convert). Las URLs de video.twimg.com no caducan pronto.
 */
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 50;
const cache = new Map<string, { info: TwitterVideoInfo; expires: number }>();

/** Videos MP4 de un post de X/Twitter, del de mayor calidad al de menor. */
export async function getTwitterVideoUrl(statusUrl: string): Promise<TwitterVideoInfo> {
  const tweetId = tweetIdFromUrl(statusUrl);
  const cached = cache.get(tweetId);
  if (cached && cached.expires > Date.now()) return cached.info;

  let info: TwitterVideoInfo;
  try {
    info = await fromYtDlp(statusUrl, tweetId);
  } catch (ytDlpError) {
    console.warn("X: yt-dlp falló, se intenta la API de syndication.", ytDlpError);
    try {
      info = await fromSyndication(tweetId);
    } catch {
      throw ytDlpError;
    }
  }

  if (info.variants.length > 0) {
    cache.delete(tweetId);
    cache.set(tweetId, { info, expires: Date.now() + CACHE_TTL_MS });
    while (cache.size > CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }
  return info;
}
