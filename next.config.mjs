/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverComponentsExternalPackages: ['youtube-dl-exec', 'fluent-ffmpeg', '@ffmpeg-installer/ffmpeg'],
    // Los binarios se ejecutan con una ruta armada en tiempo de ejecución
    // (src/lib/ffmpeg.ts), así que Next no los detecta al empaquetar la
    // función. Sin esto, en Vercel no existe ffmpeg y el MP3 falla con 500.
    // Solo se incluye el binario de la plataforma donde se hace el build.
    outputFileTracingIncludes: {
      '/api/convert': ['./node_modules/@ffmpeg-installer/*/ffmpeg*'],
    },
  },
};

export default nextConfig;
