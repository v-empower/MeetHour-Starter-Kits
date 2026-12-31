# Meet Hour starter kit: Drupal 11 with the kit module (meethour_kit). docker compose up (from the kit folder) builds
# and runs it on http://localhost:8080. The first start installs Drupal with Drush (SQLite in the kit-data volume, no
# setup screen) and enables the module, which serves the kit's pages and /api/kit/*.
FROM drupal:11.5-php8.4-apache

WORKDIR /opt/drupal

# Drush installs the site on the first start and keeps it up to date on every start.
RUN composer require --no-interaction --no-progress --no-audit "drush/drush:^13.8" \
 && composer clear-cache \
 && ln -s /opt/drupal/vendor/bin/drush /usr/local/bin/drush

# Apache as a non-root user on port 8080. The code belongs to root; www-data writes only to the kit-data volume
# (/var/lib/meethour-kit: the SQLite database, public files, the hash salt, config sync).
RUN sed -ri 's/^Listen 80$/Listen 8080/' /etc/apache2/ports.conf \
 && sed -ri 's#<VirtualHost \*:80>#<VirtualHost *:8080>#' /etc/apache2/sites-available/000-default.conf \
 && echo 'ServerName localhost' > /etc/apache2/conf-available/servername.conf && a2enconf -q servername \
 && mkdir -p /var/lib/meethour-kit \
 && chown www-data:www-data /var/lib/meethour-kit \
 && rm -rf web/sites/default/files && ln -s /var/lib/meethour-kit/files web/sites/default/files

COPY docker/settings.php web/sites/default/settings.php
COPY docker/kit-entrypoint.sh /usr/local/bin/kit-entrypoint
COPY meethour_kit web/modules/custom/meethour_kit
# The kit's theme and use case (the Meet Hour Studio download writes web/kit.config.json).
COPY kit.config.json web/modules/custom/meethour_kit/kit.config.json
RUN chmod 755 /usr/local/bin/kit-entrypoint \
 && chown -R root:root /opt/drupal/web \
 && chmod 444 web/sites/default/settings.php

ENV KIT_DATA_DIR=/var/lib/meethour-kit
USER www-data
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=90s --retries=5 CMD curl -fsS http://127.0.0.1:8080/api/kit/health || exit 1
ENTRYPOINT ["kit-entrypoint"]
CMD ["apache2-foreground"]
