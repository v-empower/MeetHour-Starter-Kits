# Meet Hour starter kit: Django web app + kit API. docker compose up (from the kit folder) builds and runs it on
# http://localhost:8000. Data: SQLite in /app/data (a volume in docker-compose.yml).
FROM python:3.12-slim AS deps
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_NO_CACHE_DIR=1
RUN python -m venv /venv
COPY requirements.txt /tmp/requirements.txt
RUN /venv/bin/pip install -r /tmp/requirements.txt

FROM python:3.12-slim AS run
ENV PATH=/venv/bin:$PATH PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8000
WORKDIR /app
RUN groupadd --system kit && useradd --system --gid kit --home-dir /app kit && mkdir -p /app/data && chown kit:kit /app/data
COPY --from=deps /venv /venv
# The app, kit.config.json, kit/catalog.json and the theme photos (public/themes).
COPY --chown=kit:kit . .
USER kit
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/kit/health', timeout=2)" || exit 1
# Tables first (only what is missing), then Gunicorn: two workers with threads, so the page polls and the webhook test
# (the app posting to its own receiver) are answered while another request runs.
CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn starterkit.wsgi --bind 0.0.0.0:8000 --workers 2 --threads 4 --access-logfile - --error-logfile -"]
