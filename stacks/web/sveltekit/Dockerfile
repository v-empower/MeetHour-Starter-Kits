# Meet Hour starter kit: SvelteKit web app + kit API (adapter-node). docker compose up (from the kit folder) builds and runs it.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
COPY . .
RUN npm run build

# The build is self-contained (everything is bundled): the image needs build/, the kit's catalog and config, and Node.
FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=5173 HOST=0.0.0.0
RUN addgroup -S kit && adduser -S kit -G kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/build ./build
COPY --from=build /app/kit.config.json ./kit.config.json
COPY --from=build /app/kit ./kit
USER kit
EXPOSE 5173
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:5173/api/kit/health || exit 1
CMD ["node", "build"]
