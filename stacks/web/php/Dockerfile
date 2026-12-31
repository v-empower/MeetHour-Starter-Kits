# Meet Hour starter kit: Core PHP web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:8000. Data: SQLite in /app/data (a volume in docker-compose.yml).
FROM php:8.3-cli-alpine

# pdo_sqlite, curl and mbstring come with the official image; nothing else is needed (no framework, no Composer).
RUN php -m | grep -qi pdo_sqlite && php -m | grep -qi curl && php -m | grep -qi mbstring

WORKDIR /app
COPY . .
# The code stays owned by root (read-only for the app); only data/ is the app's.
RUN mkdir -p data \
 && addgroup -S kit && adduser -S kit -G kit \
 && chown -R kit:kit /app/data

USER kit
# Several workers: the waiting room and host dashboard poll while pages load, and "Send a test webhook" calls the
# kit's own receiver.
ENV PHP_CLI_SERVER_WORKERS=4
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 CMD wget -qO- http://127.0.0.1:8000/api/kit/health || exit 1
# PHP's built-in server with public/index.php as its router (it serves public/ files itself). Settings come from the
# environment (docker compose passes the kit folder's .env); tables and demo data are made on the first request.
CMD ["php", "-S", "0.0.0.0:8000", "-t", "public", "public/index.php"]
