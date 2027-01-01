"""
Django settings for the Meet Hour starter kit (web pages and the kit API).

The kit's own settings (Meet Hour keys, host code, KIT_THEME, KIT_BRAND_* ...) are environment variables, read when they
are used (starterkit/kit/kitconfig.py). docker compose passes the kit folder's .env; without Docker
(python manage.py runserver) that file is read here too. Values already set win.
"""
import os
import secrets
import sys
from pathlib import Path

from . import envfile

BASE_DIR = Path(__file__).resolve().parent.parent

# The kit folder (one level up, next to docker-compose.yml) keeps the .env that docker compose reads.
if (BASE_DIR.parent / 'docker-compose.yml').is_file() and 'test' not in sys.argv[1:2]:
    envfile.load(BASE_DIR.parent / '.env')


def _bool(name: str, default: bool = False) -> bool:
    value = os.environ.get(name, '').strip().lower()
    return default if value == '' else value in ('1', 'true', 'yes', 'on')


# Set DJANGO_SECRET_KEY for your deployment. Without it a new key is made at every start: fine for the demo, as the
# kit signs nothing with it (the host cookie is a hash of the host code, guests use their own booking token).
SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY') or secrets.token_urlsafe(50)

DEBUG = _bool('DJANGO_DEBUG')

# Phones and emulators reach the kit by the computer's own address (192.168.x.x, 10.0.2.2), so any host by default.
# List your domains in DJANGO_ALLOWED_HOSTS (comma separated) to restrict it; the kit always reaches itself on 127.0.0.1.
ALLOWED_HOSTS = [h.strip() for h in os.environ.get('DJANGO_ALLOWED_HOSTS', '*').split(',') if h.strip()] or ['*']
if '*' not in ALLOWED_HOSTS:
    ALLOWED_HOSTS += ['127.0.0.1', 'localhost']

INSTALLED_APPS = [
    'django.contrib.contenttypes',
    'starterkit.kit',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    # The theme photos, kit.css and the page scripts (public/) at /themes/*, /css/*, /js/*.
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'starterkit.urls'
WSGI_APPLICATION = 'starterkit.wsgi.application'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'starterkit.kit.context.layout',
            ],
        },
    },
]

# SQLite in data/ (a Docker volume at /app/data). IMMEDIATE transactions take the write lock first, so the booking
# checks (free slot, seats left) see every booking, also with several Gunicorn workers.
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': os.environ.get('KIT_DB_PATH') or BASE_DIR / 'data' / 'kit.sqlite',
        'OPTIONS': {
            'transaction_mode': 'IMMEDIATE',
            'timeout': 20,
            'init_command': 'PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;',
        },
    }
}
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
Path(DATABASES['default']['NAME']).parent.mkdir(parents=True, exist_ok=True)

LANGUAGE_CODE = 'en'
TIME_ZONE = 'UTC'
USE_I18N = False
USE_TZ = True

# Paths are matched as written (/book, /api/kit/health): no redirects to a trailing slash.
APPEND_SLASH = False

# public/ is served at the site root by WhiteNoise (no collectstatic step).
STATIC_URL = '/static/'
WHITENOISE_ROOT = BASE_DIR / 'public'
WHITENOISE_USE_FINDERS = False
# Under runserver (development) changed files in public/ are served at once; Gunicorn reads the list at start.
WHITENOISE_AUTOREFRESH = DEBUG or 'runserver' in sys.argv[1:2]

# Behind an HTTPS proxy: trust its X-Forwarded-Proto (set DJANGO_SECURE_PROXY_SSL_HEADER=1).
if _bool('DJANGO_SECURE_PROXY_SSL_HEADER'):
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')

# The theme catalog and the kit's choices (written by the kit generator).
KIT_CATALOG_PATH = BASE_DIR / 'kit' / 'catalog.json'
KIT_CONFIG_PATH = BASE_DIR / 'kit.config.json'
KIT_ICONS_PATH = BASE_DIR / 'starterkit' / 'kit' / 'icons' / 'feather.json'

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'filters': {'upstream': {'()': 'starterkit.kit.logfilters.SkipUpstreamAnswers'}},
    'handlers': {'console': {'class': 'logging.StreamHandler'}},
    'root': {'handlers': ['console'], 'level': 'WARNING'},
    'loggers': {'django.request': {'handlers': ['console'], 'level': 'ERROR', 'filters': ['upstream'], 'propagate': False}},
}
