/** @type {import('next').NextConfig} */
const nextConfig = {
  // En Docker/Render se genera un servidor autónomo (.next/standalone).
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  experimental: {
    serverComponentsExternalPackages: ['youtube-dl-exec', 'fluent-ffmpeg', '@ffmpeg-installer/ffmpeg'],
    // En Vercel: los binarios se ejecutan con una ruta armada en tiempo de
    // ejecución (src/lib/ffmpeg.ts, src/lib/youtube.ts), así que Next no los
    // detecta al empaquetar las funciones. Sin esto no existen ffmpeg ni
    // yt-dlp (bin/yt-dlp, que descarga scripts/fetch-yt-dlp.mjs).
    // En Docker no hace falta: se usan FFMPEG_PATH y YTDLP_PATH.
    outputFileTracingIncludes:
      process.env.NEXT_OUTPUT === 'standalone'
        ? undefined
        : {
            '/api/convert': ['./node_modules/@ffmpeg-installer/*/ffmpeg*', './bin/yt-dlp'],
            '/api/info': ['./bin/yt-dlp'],
          },
  },
};

export default nextConfig;
