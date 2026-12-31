# Meet Hour starter kit: Rust (Axum) web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:8080. Data: a JSON file in /app/data (a volume in docker-compose.yml).
FROM rust:1-alpine AS build
RUN apk add --no-cache musl-dev
WORKDIR /src
# The dependencies first, in their own layer: rebuilt only when Cargo.toml or Cargo.lock change.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs && cargo build --release --locked && rm -rf src
# Then the kit: one static binary (musl, rustls; no OpenSSL). The templates and static files are built in; the kit's
# own data (kit/catalog.json, kit.config.json, the theme photos) goes next to it.
COPY . .
RUN touch src/main.rs && cargo build --release --locked \
 && mkdir -p /out/app/data /out/app/static \
 && cp target/release/meethour-kit /out/meethour-kit \
 && cp -r kit /out/app/kit \
 && if [ -f kit.config.json ]; then cp kit.config.json /out/app/; fi \
 && if [ -d static/themes ]; then cp -r static/themes /out/app/static/themes; fi

# Distroless: no shell or package manager, runs as the non-root user "nonroot" (uid 65532).
FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=build --chown=nonroot:nonroot /out/app /app
COPY --from=build /out/meethour-kit /usr/local/bin/meethour-kit
USER nonroot
ENV PORT=8080
EXPOSE 8080
# The binary checks itself (the image has no curl or wget).
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 CMD ["/usr/local/bin/meethour-kit", "--healthcheck"]
ENTRYPOINT ["/usr/local/bin/meethour-kit"]
