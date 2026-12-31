# Meet Hour starter kit: Remix (React Router 7) web app + kit API. docker compose up (from the kit folder) builds and runs it.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi
COPY . .
# The 22 theme photos in public/ go into build/client with the rest of the browser files.
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 KIT_STORE_PATH=/app/data/kit-store.json
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/build ./build
# Read at runtime: the theme and use case (kit.config.json) and the catalog of themes and use cases.
COPY --from=build /app/kit.config.json ./kit.config.json
COPY --from=build /app/kit ./kit
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:3000/api/kit/health || exit 1
CMD ["node_modules/.bin/react-router-serve", "./build/server/index.js"]
