# Meet Hour starter kit: React (Vite) web app + Node.js (Express) kit API. docker compose up (from the kit folder) builds
# and runs it on port 3000.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# dist/client: the React app, with public/ (the 22 theme photos in public/themes); dist/server: the Node server.
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0
RUN addgroup -S kit && adduser -S kit -G kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/kit.config.json ./kit.config.json
COPY --from=build /app/kit ./kit
USER kit
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:3000/api/kit/health || exit 1
CMD ["node", "dist/server/index.js"]
