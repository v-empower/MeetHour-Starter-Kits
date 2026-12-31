# Meet Hour starter kit: Go web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:8080. Data: SQLite in /app/data (a volume in docker-compose.yml).
FROM golang:1.25 AS build
WORKDIR /src
COPY . .
# One static binary: pure Go SQLite, no cgo. The templates and static files are built in; the kit's own data
# (kit/catalog.json, kit.config.json, the theme photos) goes next to it. The module and build caches are removed in
# the same step, so the build leaves about 25 MB on disk instead of half a gigabyte.
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/meethour-kit . \
 && go clean -cache -modcache \
 && mkdir -p /out/app/data /out/app/static \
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
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 CMD ["/usr/local/bin/meethour-kit", "-healthcheck"]
ENTRYPOINT ["/usr/local/bin/meethour-kit"]
