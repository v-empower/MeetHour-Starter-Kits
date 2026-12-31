# Meet Hour starter kit: Astro web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:4321. Data: a JSON file in /app/data (a volume in docker-compose.yml).
FROM node:22-alpine AS build
WORKDIR /app
ENV ASTRO_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS run
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321 ASTRO_TELEMETRY_DISABLED=1
WORKDIR /app
# The image's own non-root user (node) owns the data folder; the app runs as that user.
RUN mkdir -p /app/data && chown node:node /app/data
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
# dist/server: the pages and the kit API; dist/client: public/ (kit.css, the page scripts, the theme photos).
COPY --from=build /app/dist ./dist
COPY --from=build /app/kit ./kit
COPY --from=build /app/kit.config.json ./kit.config.json
USER node
EXPOSE 4321
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/kit/health" >/dev/null || exit 1
CMD ["node", "dist/server/entry.mjs"]
