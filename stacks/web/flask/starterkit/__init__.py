"""
The Meet Hour starter kit's web app and kit API in Flask: create_app() builds the app (app.py runs it).

public/ is served at the site root (css/kit.css, the page scripts, the theme photos under themes/). The kit's settings
come from the environment; without Docker they are also read from this folder's .env and the kit folder's .env one
level up (next to docker-compose.yml), the way docker compose reads them. Values already set win.
"""
import logging

from flask import Flask, jsonify, render_template, request
from werkzeug.exceptions import HTTPException

from . import envfile, kitconfig as kit
from .errors import KitError, MeetHourError

log = logging.getLogger(__name__)


def load_env() -> None:
    """This app's own .env, then the kit folder's .env (only when docker-compose.yml is next to it)."""
    envfile.load(kit.ROOT / '.env')
    if (kit.ROOT.parent / 'docker-compose.yml').is_file():
        envfile.load(kit.ROOT.parent / '.env')


def _json(data: dict, status: int):
    res = jsonify(data)
    res.status_code = status
    return res


def _is_api() -> bool:
    return request.path == '/api' or request.path.startswith('/api/')


def create_app(env_files: bool = True) -> Flask:
    """The app; env_files=False leaves the .env files alone (tests set the environment themselves)."""
    if env_files:
        load_env()
    app = Flask(__name__, static_folder=str(kit.ROOT / 'public'), static_url_path='')
    app.jinja_env.trim_blocks = True
    app.jinja_env.lstrip_blocks = True
    app.json.sort_keys = False  # the contract's field order
    app.json.ensure_ascii = False
    app.config['MAX_CONTENT_LENGTH'] = 1024 * 1024  # JSON bodies and webhooks are small

    from . import api, pages
    app.register_blueprint(api.bp)
    app.register_blueprint(pages.bp)

    @app.after_request
    def no_store(res):
        if _is_api():
            res.headers['Cache-Control'] = 'no-store'
        return res

    @app.errorhandler(KitError)
    def kit_error(e: KitError):
        return _json({'error': e.code, 'message': e.message, **e.extra}, e.status)

    @app.errorhandler(MeetHourError)
    def meethour_error(e: MeetHourError):
        if kit.mode() == 'demo':
            return _json({'error': 'demo_unavailable', 'message': e.message, 'code': e.reason}, 503)
        if e.plan_missing():
            # Live mode on a plan without the feature: say which Meet Hour plan the use case needs (contract › Plans).
            plan = str(kit.use_case().get('plan') or 'developer')
            return _json({'error': 'plan_required', 'plan': plan, 'message': f'This needs the Meet Hour {plan.capitalize()} plan.'}, 402)
        # One log line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
        log.warning('Meet Hour: %s (status %s, code %s)', e.message, e.status, e.reason)
        return _json({'error': 'meethour', 'message': e.message, 'code': e.reason}, 502)

    @app.errorhandler(404)
    @app.errorhandler(405)
    def not_found(e):
        if _is_api():
            # Unknown host routes need the host sign-in first, like the known ones.
            if request.path.startswith('/api/kit/host/') and not api.is_host():
                return _json({'error': 'host_auth', 'message': 'Sign in with the host code.'}, 401)
            return _json({'error': 'not_found', 'message': 'No such kit API route.'}, 404)
        return render_template('404.html', title='Not found'), 404

    @app.errorhandler(Exception)
    def other_error(e: Exception):
        if isinstance(e, HTTPException):
            return _json({'error': 'http', 'message': e.description or 'The request could not be handled.'}, e.code or 500) if _is_api() else e
        log.exception('Kit error')
        if _is_api():
            return _json({'error': 'server', 'message': 'Something went wrong. Please try again.'}, 500)
        return 'Something went wrong. Please try again.', 500

    return app
