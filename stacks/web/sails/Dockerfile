# Meet Hour starter kit: Sails.js web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:1337. Data: a JSON file in /app/data (a volume in docker-compose.yml).
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --no-audit --no-fund; else npm install --omit=dev --no-audit --no-fund; fi

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=1337 HOST=0.0.0.0
RUN addgroup -S kit && adduser -S kit -G kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=deps /app/node_modules ./node_modules
COPY package.json app.js .sailsrc ./
COPY api ./api
COPY config ./config
COPY views ./views
COPY assets ./assets
COPY kit.config.json ./kit.config.json
COPY kit ./kit
USER kit
EXPOSE 1337
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 CMD wget -qO- http://127.0.0.1:1337/api/kit/health || exit 1
CMD ["node", "app.js"]
