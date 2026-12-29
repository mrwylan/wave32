# syntax=docker/dockerfile:1

# --- Stage 1: Build static SPA natively on the runner architecture ---
# Running the Node/Vite build on $BUILDPLATFORM avoids slow QEMU emulation
# while producing identical architecture-independent static assets.
FROM --platform=$BUILDPLATFORM node:26-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src

RUN npm test && npm run build

# --- Stage 2: Serve via Rust static-web-server (MIT/Apache 2.0, multi-arch amd64/arm64) ---
FROM ghcr.io/static-web-server/static-web-server:2-alpine AS runtime

LABEL org.opencontainers.image.title="Wave32" \
      org.opencontainers.image.description="Wave32 — Unofficial Wavetable Editor for MicroFreak (32x2048 browser wavetable lab)" \
      org.opencontainers.image.source="https://github.com/mrwylan/wave32" \
      org.opencontainers.image.vendor="mrwylan"

ENV SERVER_CONFIG_FILE=/home/sws/sws.toml

COPY --chown=sws:sws docker/sws.toml /home/sws/sws.toml
COPY --from=builder --chown=sws:sws /app/dist /home/sws/public

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --spider --tries=1 -q http://127.0.0.1:8080/health || exit 1
