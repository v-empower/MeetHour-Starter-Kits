# Meet Hour starter kit: Vue.js web app + kit API server (Node.js). docker compose up (from the kit folder) builds and
# runs it on http://localhost:5173. Data: a JSON file in /app/data (a volume in docker-compose.yml).
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

# The Vue app (dist/client, with the theme photos from public/themes) and the kit server bundle (dist/server).
FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev; else npm install --omit=dev; fi

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=5173 LISTEN_HOST=0.0.0.0
RUN addgroup -S kit && adduser -S kit -G kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/dist ./dist
COPY --from=build /app/kit.config.json ./kit.config.json
COPY --from=build /app/kit ./kit
USER kit
EXPOSE 5173
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:5173/api/kit/health || exit 1
CMD ["node", "dist/server/index.js"]
