# Meet Hour starter kit: WordPress with the kit plugin (meethour-starter-kit). docker compose up (from the kit folder)
# builds and runs it on http://localhost:8080, with MariaDB for WordPress itself. On the first start WP-CLI installs
# WordPress and activates the plugin (no setup screens); the plugin serves the kit's pages and /api/kit/*.
FROM wordpress:7.2-php8.3-apache

# WP-CLI from the official WordPress CLI image.
COPY --from=wordpress:cli-3.0.1-php8.3 /usr/local/bin/wp /usr/local/bin/wp

# The kit plugin's SQLite store needs pdo_sqlite (in the official image), WordPress needs mysqli.
RUN php -m | grep -qi pdo_sqlite && php -m | grep -qi mysqli

# Apache as a non-root user on port 8080, serving /var/www/wordpress (the image's /var/www/html is a volume, which
# would keep old plugin code after a rebuild).
RUN sed -ri 's/^Listen 80$/Listen 8080/' /etc/apache2/ports.conf \
 && sed -ri 's#<VirtualHost \*:80>#<VirtualHost *:8080>#; s#/var/www/html#/var/www/wordpress#g' /etc/apache2/sites-available/000-default.conf \
 && echo 'ServerName localhost' > /etc/apache2/conf-available/servername.conf && a2enconf -q servername \
 && cp -a /usr/src/wordpress /var/www/wordpress \
 && rm -rf /var/www/wordpress/wp-content/plugins/akismet /var/www/wordpress/wp-content/plugins/hello.php \
 && cp /var/www/wordpress/wp-config-docker.php /var/www/wordpress/wp-config.php \
 && mkdir -p /var/lib/meethour-kit /var/www/wordpress/wp-content/uploads \
 && chown -R root:root /var/www/wordpress \
 && chown www-data:www-data /var/lib/meethour-kit /var/www/wordpress/wp-content/uploads

COPY docker/htaccess /var/www/wordpress/.htaccess
COPY docker/kit-entrypoint.sh /usr/local/bin/kit-entrypoint
COPY meethour-starter-kit /var/www/wordpress/wp-content/plugins/meethour-starter-kit
# The kit's theme and use case (the Meet Hour Studio download writes web/kit.config.json).
COPY kit.config.json /var/www/wordpress/wp-content/plugins/meethour-starter-kit/kit.config.json
RUN chmod 755 /usr/local/bin/kit-entrypoint

# wp-config.php reads everything from the environment (docker compose passes the kit folder's .env): the database,
# keys and salts (kit-entrypoint keeps random ones in the kit-data volume), and the site address from KIT_PUBLIC_URL.
ENV WORDPRESS_DB_HOST=db \
    WORDPRESS_DB_NAME=wordpress \
    WORDPRESS_DB_USER=wordpress \
    KIT_DB_PATH=/var/lib/meethour-kit/kit.sqlite \
    WORDPRESS_CONFIG_EXTRA="if (getenv('KIT_PUBLIC_URL')) { define('WP_HOME', rtrim(getenv('KIT_PUBLIC_URL'), '/')); define('WP_SITEURL', WP_HOME); } define('DISALLOW_FILE_MODS', true); define('WP_AUTO_UPDATE_CORE', false);"

WORKDIR /var/www/wordpress
USER www-data
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=5 CMD curl -fsS http://127.0.0.1:8080/api/kit/health || exit 1
ENTRYPOINT ["kit-entrypoint"]
CMD ["apache2-foreground"]
