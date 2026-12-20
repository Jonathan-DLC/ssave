import { NextRequest, NextResponse } from "next/server";
import { getYouTubeAudio, getYouTubeInfo, sanitizeFilename, streamYouTubeVideo } from "@/lib/youtube";
import { getTwitterVideoUrl } from "@/lib/twitter";
import { isFfmpegAvailable, transcodeToMp3Stream } from "@/lib/ffmpeg";
import { contentDisposition, detectPlatform, isFormat, isTwitterVideoUrl } from "@/lib/platform";

// Transcodificar a MP3 puede tardar más que el límite por defecto de Vercel.
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const url: unknown = body?.url;
    const format: unknown = body?.format;
    const qualityId: unknown = body?.qualityId;

    if (typeof url !== "string" || !url.trim() || !isFormat(format)) {
      return NextResponse.json({ error: "URL y formato (mp4 o mp3) son requeridos." }, { status: 400 });
    }
    if (qualityId !== undefined && typeof qualityId !== "string") {
      return NextResponse.json({ error: "Calidad no válida." }, { status: 400 });
    }

    const cleanUrl = url.trim();
    const platform = detectPlatform(cleanUrl);
    if (!platform) {
      return NextResponse.json({ error: "URL no soportada." }, { status: 400 });
    }

    // El MP3 (y el MP4 de YouTube) necesitan ffmpeg: si falta, avisar con un
    // error claro en vez de romper el stream a mitad de respuesta.
    const needsFfmpeg = format === "mp3" || platform === "youtube";
    if (needsFfmpeg && !isFfmpegAvailable()) {
      console.error("ffmpeg no está disponible en este servidor.");
      return NextResponse.json({ error: "La conversión no está disponible en este servidor." }, { status: 503 });
    }

    // YouTube
    if (platform === "youtube") {
      try {
        if (format === "mp3") {
          const { title, audioUrl } = await getYouTubeAudio(cleanUrl);
          return new NextResponse(transcodeToMp3Stream(audioUrl), {
            headers: {
              "Content-Type": "audio/mpeg",
              "Content-Disposition": contentDisposition(sanitizeFilename(title), "mp3"),
            },
          });
        }

        // MP4: yt-dlp une video + audio con ffmpeg y lo envía por stdout.
        // La info suele venir de la cache (se pidió al pegar el enlace) y se
        // reutiliza para que yt-dlp no vuelva a extraerla.
        const info = await getYouTubeInfo(cleanUrl);
        return new NextResponse(streamYouTubeVideo(cleanUrl, qualityId, info), {
          headers: {
            "Content-Type": "video/mp4",
            "Content-Disposition": contentDisposition(sanitizeFilename(info.title), "mp4"),
          },
        });
      } catch (error) {
        console.error("YouTube error:", error);
        return NextResponse.json({ error: "Error al procesar YouTube." }, { status: 500 });
      }
    }

    // X / Twitter
    try {
      const tweetData = await getTwitterVideoUrl(cleanUrl);
      if (!tweetData.videoUrl) {
        return NextResponse.json({ error: "El tweet no tiene video." }, { status: 404 });
      }

      const filename = sanitizeFilename(tweetData.title || "twitter_video");

      if (format === "mp4") {
        // qualityId es la URL de una variante: solo se acepta si pertenece a
        // ESTE tweet y al CDN de video de X (evita que el servidor descargue
        // URLs arbitrarias enviadas por el cliente).
        let targetUrl = tweetData.videoUrl;
        if (qualityId) {
          const variant = tweetData.variants.find((v) => v.url === qualityId);
          if (!variant || !isTwitterVideoUrl(variant.url)) {
            return NextResponse.json({ error: "Calidad no válida para este tweet." }, { status: 400 });
          }
          targetUrl = variant.url;
        }

        const response = await fetch(targetUrl);
        if (!response.ok || !response.body) {
          throw new Error(`El CDN de X respondió ${response.status}`);
        }
        return new NextResponse(response.body, {
          headers: {
            "Content-Type": "video/mp4",
            "Content-Disposition": contentDisposition(filename, "mp4"),
          },
        });
      }

      // MP3: transcodificar con ffmpeg
      return new NextResponse(transcodeToMp3Stream(tweetData.videoUrl), {
        headers: {
          "Content-Type": "audio/mpeg",
          "Content-Disposition": contentDisposition(filename, "mp3"),
        },
      });
    } catch (error) {
      console.error("Twitter error:", error);
      return NextResponse.json({ error: "Error al procesar X (Twitter)." }, { status: 500 });
    }
  } catch (error) {
    console.error("API error:", error);
    return NextResponse.json({ error: "Error interno del servidor." }, { status: 500 });
  }
}
