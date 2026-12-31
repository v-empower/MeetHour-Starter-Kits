# Meet Hour starter kit: Nuxt web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:3000. Data: a JSON file in /app/data (a volume in docker-compose.yml).
FROM node:22-alpine AS build
WORKDIR /app
ENV NUXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund --ignore-scripts; else npm install --no-audit --no-fund --ignore-scripts; fi
COPY . .
RUN npm run build

# The build output (.output) carries its own server dependencies: no node_modules in the final image.
FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
RUN addgroup -S kit && adduser -S kit -G kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=build /app/.output ./.output
COPY --from=build /app/kit.config.json ./kit.config.json
COPY --from=build /app/kit ./kit
USER kit
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 CMD wget -qO- http://127.0.0.1:3000/api/kit/health || exit 1
CMD ["node", ".output/server/index.mjs"]
