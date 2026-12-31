# Meet Hour starter kit: NestJS web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:3000. Data: a JSON file in /app/data (a volume in docker-compose.yml).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS run
ENV NODE_ENV=production PORT=3000
WORKDIR /app
# The image's own non-root user (node) owns the data folder; the app runs as that user.
RUN mkdir -p /app/data && chown node:node /app/data
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# The pages, kit.css and the page scripts, the theme photos, kit/catalog.json and kit.config.json.
COPY --from=build /app/views ./views
COPY --from=build /app/public ./public
COPY --from=build /app/kit ./kit
COPY --from=build /app/kit.config.json ./kit.config.json
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/kit/health" >/dev/null || exit 1
CMD ["node", "dist/main.js"]
