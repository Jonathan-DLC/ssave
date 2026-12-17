export type Platform = "youtube" | "twitter";
export type Format = "mp4" | "mp3";

const YT_REGEX = /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be|m\.youtube\.com)\/.+/i;
const TW_REGEX = /^(https?:\/\/)?(www\.)?(twitter\.com|x\.com)\/.+\/status\/.+/i;

/**
 * Detecta la plataforma de una URL. Es la única fuente de verdad: la usan
 * el cliente, las rutas de la API y los tests.
 */
export function detectPlatform(url: string): Platform | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (YT_REGEX.test(trimmed)) return "youtube";
  if (TW_REGEX.test(trimmed)) return "twitter";
  return null;
}

export function isFormat(value: unknown): value is Format {
  return value === "mp4" || value === "mp3";
}

/** Hosts desde los que el servidor acepta descargar videos de X/Twitter. */
const TWITTER_VIDEO_HOSTS = new Set(["video.twimg.com"]);

/** Comprueba que una URL sea https y apunte al CDN de video de X/Twitter. */
export function isTwitterVideoUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && TWITTER_VIDEO_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Construye un Content-Disposition válido para cualquier nombre:
 * un `filename` ASCII como respaldo y `filename*` con el nombre real en UTF-8.
 */
export function contentDisposition(baseName: string, extension: Format): string {
  const full = `${baseName}.${extension}`;
  const ascii = full
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(full)}`;
}

/** Lee el nombre de archivo de un Content-Disposition, prefiriendo `filename*`. */
export function filenameFromContentDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // sigue con el respaldo ASCII
    }
  }
  const plain = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  return plain ? plain[1].trim() : null;
}
