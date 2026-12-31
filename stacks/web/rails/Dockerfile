# Meet Hour starter kit: Ruby on Rails web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:3000. Data: SQLite in /app/data (a volume in docker-compose.yml).
ARG RUBY_VERSION=3.4
FROM ruby:${RUBY_VERSION}-slim AS base
WORKDIR /app
ENV RAILS_ENV=production BUNDLE_DEPLOYMENT=1 BUNDLE_PATH=/usr/local/bundle BUNDLE_WITHOUT=development:test

# Gems with native extensions (puma, json, bigdecimal ...) are built here, without the compilers in the final image.
FROM base AS build
RUN apt-get update -qq && apt-get install --no-install-recommends -y build-essential libyaml-dev && rm -rf /var/lib/apt/lists/*
COPY Gemfile Gemfile.lock ./
RUN bundle install && rm -rf ~/.bundle "${BUNDLE_PATH}"/ruby/*/cache

FROM base
RUN groupadd --system kit && useradd --system --gid kit --create-home --home-dir /home/kit kit
COPY --from=build /usr/local/bundle /usr/local/bundle
# The app, kit.config.json, kit/catalog.json and the theme photos (public/themes).
COPY --chown=kit:kit . .
RUN mkdir -p data tmp log && chown -R kit:kit data tmp log && chmod +x bin/*
USER kit
ENV PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=5 \
  CMD ruby -rnet/http -e 'exit Net::HTTP.get_response(URI("http://127.0.0.1:3000/api/kit/health")).is_a?(Net::HTTPSuccess)' || exit 1
# bin/docker-entrypoint makes (or updates) the SQLite database, then Puma serves 0.0.0.0:3000 with threads, so the page
# polls and the webhook test (the kit posting to its own receiver) are answered while another request runs.
ENTRYPOINT ["/app/bin/docker-entrypoint"]
CMD ["./bin/rails", "server"]
