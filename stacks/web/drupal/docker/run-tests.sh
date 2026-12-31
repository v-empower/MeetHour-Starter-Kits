#!/bin/sh
# The module's tests, the way Drupal runs module tests: inside a Drupal 11 codebase (the official image's /opt/drupal)
# with drupal/core-dev (PHPUnit and the Drupal coding standards) and SQLite for the kernel tests. From web/:
#   docker run --rm -v "$PWD":/app -w /app drupal:11.5-php8.4-apache sh docker/run-tests.sh
set -eu
app=$(pwd)
drupal=/opt/drupal
module=$drupal/web/modules/custom/meethour_kit

rm -rf "$module" && mkdir -p "$drupal/web/modules/custom"
cp -R "$app/meethour_kit" "$module"
if [ -f "$app/kit.config.json" ] && [ ! -f "$module/kit.config.json" ]; then
	cp "$app/kit.config.json" "$module/kit.config.json"
fi
find "$module" -name '*.php' -o -name '*.module' -o -name '*.install' | xargs -n 50 php -l >/dev/null

cd "$drupal"
# The test tools pinned for this Drupal release. -W lets them move the few packages they share with the codebase;
# --no-blocking: the image's pinned core packages have advisories and this is a throwaway test container.
version=$(composer show drupal/core | sed -n 's/^versions : \* //p')
COMPOSER_NO_AUDIT=1 composer require --quiet --no-interaction --no-progress --dev -W --no-blocking "drupal/core-dev:$version"

# Drupal coding standards (phpcs.xml.dist).
vendor/bin/phpcs --standard="$app/phpcs.xml.dist" "$module"

# Unit and kernel tests, from the web root as Drupal runs them.
mkdir -p web/sites/simpletest/browser_output
cd web
SIMPLETEST_DB="sqlite://localhost/$(mktemp -d)/kit-test.sqlite" ../vendor/bin/phpunit -c core "$module/tests"
