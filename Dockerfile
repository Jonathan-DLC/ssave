# Imagen para Render (o cualquier host con Docker): Next.js + ffmpeg + yt-dlp.

# --- Dependencias y build ---------------------------------------------------
# Node 20 para compilar: Next 14 falla al compilar con Node 24 en Linux.
FROM node:20-bookworm-slim AS build
WORKDIR /app

# youtube-dl-exec no necesita descargar yt-dlp aquí: la imagen final trae el suyo.
ENV YOUTUBE_DL_SKIP_DOWNLOAD=1 \
    YOUTUBE_DL_SKIP_PYTHON_CHECK=1 \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_OUTPUT=standalone

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# --- Imagen final -----------------------------------------------------------
# Node 24 para ejecutar: yt-dlp no acepta Node 20 como motor de JavaScript.
FROM node:24-bookworm-slim AS run
WORKDIR /app

# ffmpeg del sistema y yt-dlp autónomo (trae su propio Python).
# Se usa la versión "onedir" (yt-dlp_linux.zip): la de un solo archivo se
# descomprime entera en cada ejecución, lo que en el plan gratuito (0,1 CPU)
# agrega varios segundos a cada llamada.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl unzip \
 && curl -fsSL -o /tmp/yt-dlp.zip https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux.zip \
 && unzip -q /tmp/yt-dlp.zip -d /opt/yt-dlp \
 && rm /tmp/yt-dlp.zip \
 && chmod -R a+rX /opt/yt-dlp && chmod a+x /opt/yt-dlp/yt-dlp_linux \
 && ln -s /opt/yt-dlp/yt-dlp_linux /usr/local/bin/yt-dlp \
 && apt-get purge -y curl unzip && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/* \
 && yt-dlp --version && ffmpeg -version | head -1

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=10000 \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    YTDLP_PATH=/opt/yt-dlp/yt-dlp_linux \
    YTDLP_EXTRA_ARGS="--js-runtimes node" \
    YTDLP_COOKIES_FILE=/etc/secrets/cookies.txt
# YTDLP_EXTRA_ARGS: yt-dlp necesita un motor de JavaScript para resolver los
# desafíos de YouTube; Node ya está en la imagen.
# YTDLP_COOKIES_FILE: en Render, un "Secret File" llamado cookies.txt queda
# en /etc/secrets/cookies.txt. Si no existe, yt-dlp funciona sin cookies.

COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static

USER node
EXPOSE 10000
CMD ["node", "server.js"]
