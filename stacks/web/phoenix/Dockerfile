# Meet Hour starter kit: Phoenix web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:4000. Data: a JSON file in /app/data (a volume in docker-compose.yml).
FROM elixir:1.18-otp-27-slim AS build
ENV MIX_ENV=prod
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates >/dev/null \
 && rm -rf /var/lib/apt/lists/* && mix local.hex --force && mix local.rebar --force
WORKDIR /src
COPY mix.exs mix.lock ./
RUN mix deps.get --only prod && mix deps.compile
# The app, kit.config.json, kit/catalog.json and the theme photos (priv/static/themes, part of the release).
COPY . .
RUN mix release \
 && mkdir -p /out/data && cp -r _build/prod/rel/kit/. /out/ && cp -r kit /out/kit \
 && if [ -f kit.config.json ]; then cp kit.config.json /out/; fi

# The release carries its own Erlang runtime: the same Debian as the build image, no Elixir or compilers.
FROM debian:bookworm-slim
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends ca-certificates curl libncurses6 libstdc++6 openssl >/dev/null \
 && rm -rf /var/lib/apt/lists/* && groupadd --system kit && useradd --system --gid kit --home-dir /app kit
WORKDIR /app
COPY --from=build --chown=kit:kit /out /app
USER kit
ENV LANG=C.UTF-8 PORT=4000 KIT_ROOT=/app RELEASE_DISTRIBUTION=none
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD curl -fsS -o /dev/null http://127.0.0.1:4000/api/kit/health || exit 1
# Bandit serves 0.0.0.0:4000, every request in its own process, so the page polls and the webhook test (the kit
# posting to its own receiver) are answered while another request runs.
CMD ["/app/bin/kit", "start"]
