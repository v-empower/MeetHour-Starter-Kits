# Meet Hour starter kit: Flask web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:5050. Data: SQLite in /app/data (a volume in docker-compose.yml).
FROM python:3.13-slim AS deps
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_NO_CACHE_DIR=1
RUN python -m venv /venv
COPY requirements.txt /tmp/requirements.txt
RUN /venv/bin/pip install -r /tmp/requirements.txt

FROM python:3.13-slim AS run
ENV PATH=/venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=5050
WORKDIR /app
RUN groupadd --system kit && useradd --system --gid kit --home-dir /app kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=deps /venv /venv
# The app, kit.config.json, kit/catalog.json and the theme photos (public/themes).
COPY --chown=kit:kit . .
USER kit
EXPOSE 5050
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:5050/api/kit/health', timeout=2)" || exit 1
# Gunicorn: two workers with threads, so the page polls and the webhook test (the app posting to its own receiver) are
# answered while another request runs. Port 5050, not 5000: macOS uses 5000 for AirPlay.
CMD ["sh", "-c", "exec gunicorn app:app --bind 0.0.0.0:${PORT} --workers 2 --threads 4 --access-logfile - --error-logfile -"]
