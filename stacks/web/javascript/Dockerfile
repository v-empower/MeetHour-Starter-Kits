# Meet Hour starter kit: JavaScript / HTML pages (rendered in the browser) on the Node.js (Express) kit API server.
# docker compose up (from the kit folder) builds and runs it on http://localhost:8080. Data: a JSON file in /app/data
# (a volume in docker-compose.yml).
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --no-audit --no-fund; else npm install --omit=dev --no-audit --no-fund; fi

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0
RUN addgroup -S kit && adduser -S kit -G kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=deps /app/node_modules ./node_modules
COPY package.json server.js ./
COPY src ./src
COPY pages ./pages
COPY public ./public
COPY kit.config.json ./kit.config.json
COPY kit ./kit
USER kit
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 CMD wget -qO- http://127.0.0.1:8080/api/kit/health || exit 1
CMD ["node", "server.js"]
