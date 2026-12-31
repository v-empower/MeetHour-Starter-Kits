"""
The Meet Hour starter kit's web app and kit API in FastAPI. create_app() builds the app (app/main.py runs it): the
routers (app/routers/), errors as { error, message } under /api (the themed 404 page elsewhere), and public/ served at
the site root (css/kit.css, the page scripts, the theme photos under themes/). The kit API's docs are at /api/docs.

The kit's settings come from the environment; without Docker they are also read from this folder's .env and the kit
folder's .env one level up (next to docker-compose.yml), the way docker compose reads them. Values already set win.
"""
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import envfile, kitconfig as kit
from .deps import is_host
from .errors import KitError, MeetHourError
from .routers import host, kit as kit_api, pages, webhooks

log = logging.getLogger(__name__)

MAX_BODY = 1024 * 1024  # JSON bodies and webhooks are small


def load_env() -> None:
    """This app's own .env, then the kit folder's .env (only when docker-compose.yml is next to it)."""
    envfile.load(kit.ROOT / '.env')
    if (kit.ROOT.parent / 'docker-compose.yml').is_file():
        envfile.load(kit.ROOT.parent / '.env')


def _error(status: int, error: str, message: str, **extra) -> JSONResponse:
    """The kit API's error answer: { error, message } plus any extra fields (too_early: startsAt, Meet Hour: code)."""
    return JSONResponse({'error': error, 'message': message, **extra}, status_code=status)


def _is_api(request: Request) -> bool:
    return request.url.path == '/api' or request.url.path.startswith('/api/')


def create_app(env_files: bool = True) -> FastAPI:
    """The app; env_files=False leaves the .env files alone (tests set the environment themselves)."""
    if env_files:
        load_env()
    app = FastAPI(title='Meet Hour starter kit API', version='1.1', docs_url='/api/docs', redoc_url=None,
                  openapi_url='/api/openapi.json')
    app.include_router(kit_api.router)
    app.include_router(host.auth)
    app.include_router(host.router)
    app.include_router(webhooks.router)
    app.include_router(pages.router)
    # Last: anything no route takes is a file in public/ (or the 404 below).
    app.mount('/', StaticFiles(directory=kit.ROOT / 'public'), name='public')

    @app.middleware('http')
    async def api_headers(request: Request, call_next):
        if _is_api(request):
            try:
                too_large = int(request.headers.get('content-length') or 0) > MAX_BODY
            except ValueError:
                too_large = False
            if too_large:
                return _error(413, 'too_large', 'The request body is too large.')
        response = await call_next(request)
        if _is_api(request):
            response.headers['Cache-Control'] = 'no-store'
        return response

    @app.exception_handler(KitError)
    async def kit_error(request: Request, e: KitError):
        return _error(e.status, e.code, e.message, **e.extra)

    @app.exception_handler(MeetHourError)
    async def meethour_error(request: Request, e: MeetHourError):
        if kit.mode() == 'demo':
            return _error(503, 'demo_unavailable', e.message, code=e.reason)
        if e.plan_missing():
            # Live mode on a plan without the feature: say which Meet Hour plan the use case needs (contract › Plans).
            plan = str(kit.use_case().get('plan') or 'developer')
            return _error(402, 'plan_required', f'This needs the Meet Hour {plan.capitalize()} plan.', plan=plan)
        # One log line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
        log.warning('Meet Hour: %s (status %s, code %s)', e.message, e.status, e.reason)
        return _error(502, 'meethour', e.message, code=e.reason)

    @app.exception_handler(RequestValidationError)
    async def bad_body(request: Request, e: RequestValidationError):
        # The models take any JSON object (app/models.py), so only a body that is not JSON at all ends up here.
        return _error(422, 'invalid', 'The request body is not valid JSON.')

    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, e: StarletteHTTPException):
        if e.status_code in (404, 405):
            if not _is_api(request):
                return pages.not_found(request)
            # Unknown host routes need the host sign-in first, like the known ones.
            if request.url.path.startswith('/api/kit/host/') and not is_host(request):
                return _error(401, 'host_auth', 'Sign in with the host code.')
            return _error(404, 'not_found', 'No such kit API route.')
        if _is_api(request):
            return _error(e.status_code, 'http', str(e.detail or 'The request could not be handled.'))
        return PlainTextResponse(str(e.detail), status_code=e.status_code)

    @app.exception_handler(Exception)
    async def other_error(request: Request, e: Exception):
        log.exception('Kit error')
        if _is_api(request):
            return _error(500, 'server', 'Something went wrong. Please try again.')
        return PlainTextResponse('Something went wrong. Please try again.', status_code=500)

    return app
