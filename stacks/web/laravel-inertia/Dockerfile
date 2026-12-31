# Meet Hour starter kit: Laravel + Inertia (Vue) web app + kit API. docker compose up (from the kit folder) builds and
# runs it on http://localhost:8000. Data: SQLite in /app/database/data (a volume in docker-compose.yml).

# 1. The Vue pages, built by Vite into public/build.
FROM node:22-alpine AS pages
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY vite.config.js ./
COPY resources/js resources/js
RUN npm run build

# 2. Laravel (PHP) serves the pages and the kit API. pdo_sqlite, mbstring, openssl, curl ... come with the official
#    image; Composer from its own image.
FROM php:8.3-cli-alpine
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
ENV COMPOSER_ALLOW_SUPERUSER=1 COMPOSER_NO_INTERACTION=1
RUN php -m | grep -qi pdo_sqlite

WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-progress

COPY . .
COPY --from=pages /app/public/build public/build
RUN composer dump-autoload --no-dev --optimize \
 && mkdir -p database/data storage/framework/cache/data storage/framework/sessions storage/framework/views storage/logs bootstrap/cache \
 && addgroup -S kit && adduser -S kit -G kit \
 && chown -R kit:kit /app

USER kit
# Several workers: the waiting room and host dashboard poll while pages load (needs serve --no-reload).
ENV APP_ENV=production PHP_CLI_SERVER_WORKERS=4
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:8000/api/kit/health || exit 1
# kit:setup: .env and app key, the SQLite file, tables and demo data (only what is missing). --no-reload keeps the
# environment docker compose passes (the kit folder's .env) and lets PHP_CLI_SERVER_WORKERS apply.
CMD ["sh", "-c", "php artisan kit:setup && exec php artisan serve --host=0.0.0.0 --port=8000 --no-reload"]
