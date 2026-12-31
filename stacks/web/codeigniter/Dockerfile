# Meet Hour starter kit: CodeIgniter 4 web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:8080. Data: SQLite in /app/writable/data (a volume in docker-compose.yml).
FROM php:8.3-cli-alpine

# CodeIgniter needs intl, which the official image does not include: build it once here (icu-dev only while
# building). sqlite3, curl and mbstring come with the image. tini passes "docker stop" on to PHP.
RUN apk add --no-cache icu-libs tini \
 && apk add --no-cache --virtual .intl-build icu-dev \
 && docker-php-ext-install intl \
 && apk del .intl-build \
 && php -m | grep -qi '^intl$' && php -m | grep -qi '^sqlite3$' && php -m | grep -qi '^curl$'

# Composer from its own image.
COPY --from=composer:2 /usr/bin/composer /usr/bin/composer
ENV COMPOSER_ALLOW_SUPERUSER=1 COMPOSER_NO_INTERACTION=1

WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-progress

COPY . .
# The code stays owned by root (read-only for the app); only writable/ is the app's.
RUN composer dump-autoload --no-dev --optimize \
 && mkdir -p writable/data writable/cache writable/logs writable/session writable/uploads writable/debugbar \
 && addgroup -S kit && adduser -S kit -G kit \
 && chown -R kit:kit /app/writable

USER kit
# Several workers: the waiting room and host dashboard poll while pages load, and "Send a test webhook" calls the
# kit's own receiver.
ENV CI_ENVIRONMENT=production PHP_CLI_SERVER_WORKERS=4
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=5 CMD wget -qO- http://127.0.0.1:8080/api/kit/health || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
# The tables (php spark migrate; demo data is added on the first request), then PHP's built-in server with
# CodeIgniter's router script (what php spark serve runs). Settings come from the environment (docker compose passes
# the kit folder's .env).
CMD ["sh", "-c", "php spark migrate --no-header && exec php -S 0.0.0.0:8080 -t public vendor/codeigniter4/framework/system/rewrite.php"]
