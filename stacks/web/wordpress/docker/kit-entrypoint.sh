#!/bin/sh
# First start: WP-CLI installs WordPress and activates the Meet Hour starter kit plugin (no setup screens). Later
# starts only check. Then Apache runs in the foreground. Runs as www-data.
set -eu
cd /var/www/wordpress

# WordPress keys and salts: WORDPRESS_AUTH_KEY ... from .env, else random ones made once and kept in the kit-data volume.
salts=/var/lib/meethour-kit/wp-salts.env
if [ ! -s "$salts" ]; then
	for key in AUTH_KEY SECURE_AUTH_KEY LOGGED_IN_KEY NONCE_KEY AUTH_SALT SECURE_AUTH_SALT LOGGED_IN_SALT NONCE_SALT; do
		echo "WORDPRESS_$key=$(php -r 'echo bin2hex(random_bytes(32));')"
	done > "$salts"
	chmod 600 "$salts"
fi
while IFS='=' read -r name value; do
	eval "current=\${$name:-}"
	[ -n "$current" ] || export "$name=$value"
done < "$salts"

# The database (MariaDB starts first; this covers a slow first start).
tries=0
until php -r 'mysqli_report(MYSQLI_REPORT_OFF); $h = explode(":", getenv("WORDPRESS_DB_HOST")); exit(@mysqli_connect($h[0], getenv("WORDPRESS_DB_USER"), getenv("WORDPRESS_DB_PASSWORD"), getenv("WORDPRESS_DB_NAME"), (int) ($h[1] ?? 3306)) ? 0 : 1);'; do
	tries=$((tries + 1))
	if [ "$tries" -ge 90 ]; then
		echo "The WordPress database ($WORDPRESS_DB_HOST) cannot be reached." >&2
		exit 1
	fi
	sleep 1
done

if ! wp core is-installed >/dev/null 2>&1; then
	url="${KIT_PUBLIC_URL:-http://localhost:8080}"
	echo "Installing WordPress at $url"
	if [ -n "${WP_ADMIN_PASSWORD:-}" ]; then
		wp core install --url="$url" --title="${WP_SITE_TITLE:-Meet Hour starter kit}" --admin_user="${WP_ADMIN_USER:-admin}" \
			--admin_password="$WP_ADMIN_PASSWORD" --admin_email="${WP_ADMIN_EMAIL:-admin@example.com}" --skip-email
	else
		# WP-CLI makes a random password and prints it once (docker compose logs web).
		wp core install --url="$url" --title="${WP_SITE_TITLE:-Meet Hour starter kit}" --admin_user="${WP_ADMIN_USER:-admin}" \
			--admin_email="${WP_ADMIN_EMAIL:-admin@example.com}" --skip-email
	fi
	wp rewrite structure '/%postname%/' --quiet
fi
if ! wp plugin is-active meethour-starter-kit; then
	wp plugin activate meethour-starter-kit
fi

exec "$@"
