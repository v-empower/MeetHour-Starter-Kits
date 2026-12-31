#!/bin/sh
# First start: Drush installs Drupal (minimal profile, SQLite in the kit-data volume) and the Meet Hour starter kit
# module; there is no setup screen. Later starts: database updates and a cache rebuild, so a rebuilt image's code and
# the kept database agree. Then Apache runs in the foreground. Runs as www-data.
set -eu
data=${KIT_DATA_DIR:-/var/lib/meethour-kit}
mkdir -p "$data/files" "$data/private" "$data/config/sync"

# Drupal's hash salt: random, made once and kept in the volume (docker/settings.php reads it).
if [ ! -s "$data/hash_salt.txt" ]; then
	php -r 'echo bin2hex(random_bytes(32));' > "$data/hash_salt.txt"
	chmod 600 "$data/hash_salt.txt"
fi

cd /opt/drupal
dr() {
	vendor/bin/drush --root=/opt/drupal/web --uri="${KIT_PUBLIC_URL:-http://localhost:8080}" "$@"
}

# No database yet: install. (A database is never removed here; docker compose down -v starts again from nothing.)
if [ ! -s "$data/drupal.sqlite" ]; then
	echo "Installing Drupal with the Meet Hour starter kit module"
	# The Drupal admin account (not needed for the kit): DRUPAL_ADMIN_PASSWORD from .env, else a random password that
	# Drush prints once here (docker compose logs web).
	pass=${DRUPAL_ADMIN_PASSWORD:-}
	dr site:install minimal -y --site-name="${DRUPAL_SITE_NAME:-Meet Hour starter kit}" \
		--account-name="${DRUPAL_ADMIN_USER:-admin}" --account-mail="${DRUPAL_ADMIN_EMAIL:-admin@example.com}" \
		--site-mail="${DRUPAL_ADMIN_EMAIL:-admin@example.com}" ${pass:+"--account-pass=$pass"}
	dr pm:install -y meethour_kit
else
	dr updatedb -y
	dr cache:rebuild
fi

exec "$@"
