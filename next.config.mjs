/** @type {import('next').NextConfig} */
const nextConfig = {
  // En Docker/Render se genera un servidor autónomo (.next/standalone).
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  experimental: {
    serverComponentsExternalPackages: ['youtube-dl-exec', 'fluent-ffmpeg', '@ffmpeg-installer/ffmpeg'],
    // En Vercel: los binarios se ejecutan con una ruta armada en tiempo de
    // ejecución (src/lib/ffmpeg.ts), así que Next no los detecta al empaquetar
    // la función. Sin esto no existe ffmpeg y el MP3 falla con 500.
    // En Docker no hace falta: se usa el ffmpeg del sistema (FFMPEG_PATH).
    outputFileTracingIncludes:
      process.env.NEXT_OUTPUT === 'standalone'
        ? undefined
        : { '/api/convert': ['./node_modules/@ffmpeg-installer/*/ffmpeg*'] },
  },
};

export default nextConfig;
