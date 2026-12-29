# syntax=docker/dockerfile:1

# --- Stage 1: Build static SPA natively on the runner architecture ---
# Running the Node/Vite build on $BUILDPLATFORM avoids slow QEMU emulation
# while still producing identical architecture-independent static assets.
FROM --platform=$BUILDPLATFORM node:26-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY src ./src

RUN npm test && npm run build

# --- Stage 2: Serve via unprivileged multi-arch NGINX (linux/amd64 + linux/arm64) ---
FROM nginx/nginx-unprivileged:1.30-alpine AS runtime

LABEL org.opencontainers.image.title="Wave32" \
      org.opencontainers.image.description="Wave32 — Unofficial Wavetable Editor for MicroFreak (32x2048 browser wavetable lab)" \
      org.opencontainers.image.source="https://github.com/mrwylan/wave32" \
      org.opencontainers.image.vendor="mrwylan"

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
