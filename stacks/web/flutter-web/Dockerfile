# Meet Hour starter kit: the Flutter Web pages (app/) served by the Node.js (Express) kit API server. docker compose up
# (from the kit folder) builds the pages with Flutter, then runs the server on http://localhost:8080. Data: a JSON file
# in /app/data (a volume in docker-compose.yml).

# 1. The pages: flutter build web. Flutter comes from its git tag (the official way to install it on Linux).
FROM debian:bookworm-slim AS pages
ARG FLUTTER_VERSION=3.50.1
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git unzip xz-utils \
 && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch "${FLUTTER_VERSION}" https://github.com/flutter/flutter.git /opt/flutter
ENV PATH=/opt/flutter/bin:$PATH
RUN flutter config --no-analytics --no-cli-animations > /dev/null && flutter precache --web
WORKDIR /src
COPY app/pubspec.yaml app/pubspec.lock ./
RUN flutter pub get
COPY app/ ./
# --no-web-resources-cdn: the kit serves CanvasKit itself instead of loading it from a CDN.
RUN flutter build web --release --no-web-resources-cdn

# 2. The server's packages.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --no-audit --no-fund; else npm install --omit=dev --no-audit --no-fund; fi

# 3. The server with the built pages.
FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0
RUN addgroup -S kit && adduser -S kit -G kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=deps /app/node_modules ./node_modules
COPY package.json server.js ./
COPY src ./src
COPY public ./public
COPY kit.config.json ./kit.config.json
COPY kit ./kit
COPY --from=pages /src/build/web ./app/build/web
USER kit
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 CMD wget -qO- http://127.0.0.1:8080/api/kit/health || exit 1
CMD ["node", "server.js"]
