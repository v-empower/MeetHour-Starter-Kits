# Meet Hour starter kit: Angular web app (rendered on the server) + kit API. docker compose up (from the kit folder)
# builds and runs it.
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci; else npm install; fi

FROM node:22-alpine AS build
WORKDIR /app
ENV NG_CLI_ANALYTICS=false
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx ng build

# The server bundle carries its dependencies: the image needs no node_modules.
FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=4200 HOST=0.0.0.0
RUN addgroup -S kit && adduser -S kit -G kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=build /app/dist ./dist
COPY --from=build /app/kit.config.json ./kit.config.json
COPY --from=build /app/kit ./kit
USER kit
EXPOSE 4200
HEALTHCHECK --interval=10s --timeout=3s --retries=5 CMD wget -qO- http://127.0.0.1:4200/api/kit/health || exit 1
CMD ["node", "dist/server/server.mjs"]
