# Meet Hour starter kit: Symfony web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:8000. Data: SQLite in /app/data (a volume in docker-compose.yml).
FROM php:8.3-cli-alpine

# pdo_sqlite, ctype, iconv and mbstring come with the official image; Composer from its own image.
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
ENV COMPOSER_ALLOW_SUPERUSER=1 COMPOSER_NO_INTERACTION=1 APP_ENV=prod APP_DEBUG=0
RUN php -m | grep -qi pdo_sqlite

WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-progress

COPY . .
# The code stays owned by root (read-only for the app); only var/ (Symfony's cache, built here so the first request
# is fast) and data/ are the app's.
RUN composer dump-autoload --no-dev --optimize \
 && php bin/console cache:warmup \
 && mkdir -p data \
 && addgroup -S kit && adduser -S kit -G kit \
 && chown -R kit:kit /app/var /app/data

USER kit
# Several workers: the waiting room and host dashboard poll while pages load, and "Send a test webhook" calls the
# kit's own receiver.
ENV PHP_CLI_SERVER_WORKERS=4
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 CMD wget -qO- http://127.0.0.1:8000/api/kit/health || exit 1
# PHP's built-in server serves public/ (css, js, theme photos) and sends everything else to public/index.php.
# Settings come from the environment (docker compose passes the kit folder's .env); tables and demo data are made on
# the first request.
CMD ["php", "-S", "0.0.0.0:8000", "-t", "public"]
