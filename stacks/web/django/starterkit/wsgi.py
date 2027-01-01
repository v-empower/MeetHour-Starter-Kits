"""WSGI entry point (Gunicorn in the Docker image: gunicorn starterkit.wsgi)."""
import os

from django.core.wsgi import get_wsgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'starterkit.settings')

application = get_wsgi_application()
