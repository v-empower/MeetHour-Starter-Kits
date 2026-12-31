"""
Meet Hour API v1.2 client for the kit backend: access token, schedule meeting, join token (getjwt), webinars, contacts,
recordings, the demo token, and the webhook signature. Plain HTTPS with requests.
API reference: https://portal.meethour.io/docs/api
SDK catalogue: https://github.com/v-empower/MeetHour-Web-MobileSDKs
"""
import hashlib
import hmac
import threading
import time
from urllib.parse import quote, urlencode

import requests

from . import kitconfig as kit
from . import timeutil
from .errors import MeetHourError

USER_AGENT = 'meethour-starter-kit-flask/1.1'

# Schedule Meeting options the demo meetings accept.
DEMO_OPTIONS = ['ALLOW_GUEST', 'ENABLE_LOBBY', 'WHITE_BOARD', 'LIVEPAD', 'ENABLE_BREAKOUT_ROOMS', 'DISABLE_SCREEN_SHARING_FOR_GUEST', 'MUTE_PARTICIPANTS']

_token = {'key': None, 'value': '', 'expires': 0.0}
_token_lock = threading.Lock()


def forget_token() -> None:
    """Ask for a new access token next time (tests)."""
    with _token_lock:
        _token.update(key=None, value='', expires=0.0)


def _send(url: str, body: dict, headers: dict) -> tuple[int, object]:
    try:
        res = requests.post(url, json=body, headers=headers, timeout=(8, 20))
    except requests.RequestException:
        raise MeetHourError('Meet Hour could not be reached. Check the internet connection and MEETHOUR_API_BASE.', 503, 'unreachable')
    try:
        return res.status_code, res.json()
    except ValueError:
        return res.status_code, None


def post(path: str, body: dict, auth: bool = True) -> dict:
    """POST to the Meet Hour API with the account's access token; Meet Hour's own errors become MeetHourError."""
    headers = {'Accept': 'application/json', 'User-Agent': USER_AGENT}
    if auth:
        headers['Authorization'] = f'Bearer {access_token()}'
    status, data = _send(f"{kit.api_base()}/{path.lstrip('/')}", body, headers)
    if not isinstance(data, dict):
        raise MeetHourError(f'Meet Hour answered HTTP {status} without JSON', 502)
    if not 200 <= status < 300 or data.get('success') is False:
        message = data.get('message') if isinstance(data.get('message'), str) and data.get('message') else f'Meet Hour answered HTTP {status}'
        raise MeetHourError(message, status if status >= 400 else 502, data.get('code'), data)
    return data


def access_token() -> str:
    """OAuth password grant with the account in .env; kept until a minute before it expires."""
    key = (kit.api_base(), kit.client_id(), kit.username())
    with _token_lock:
        if _token['key'] == key and _token['expires'] > time.time():
            return _token['value']
    data = post('oauth/token', {
        'grant_type': 'password', 'client_id': kit.client_id(), 'client_secret': kit.client_secret(),
        'username': kit.username(), 'password': kit.password(), 'scope': '',
    }, auth=False)
    if not isinstance(data.get('access_token'), str) or not data['access_token']:
        raise MeetHourError('No access token in the Meet Hour answer', 502)
    try:
        ttl = int(data.get('expires_in') or 3600)
    except (TypeError, ValueError):
        ttl = 3600
    with _token_lock:
        _token.update(key=key, value=data['access_token'], expires=time.time() + max(1, ttl - 60))
    return data['access_token']


def schedule_parts(starts_at_ms: int, tz: str) -> dict:
    """Date parts Meet Hour's schedule API takes, in the kit's time zone."""
    t = timeutil.local(starts_at_ms, tz)
    return {
        'meeting_date': f'{t.day:02d}-{t.month:02d}-{t.year:04d}',
        'meeting_time': f'{(t.hour % 12) or 12:02d}:{t.minute:02d}',
        'meeting_meridiem': 'AM' if t.hour < 12 else 'PM',
    }


def schedule_meeting(title: str, starts_at_ms: int, duration_min: int, passcode: str, options: list,
                     ghost_owner: bool = False) -> dict:
    """
    Schedule a meeting on the account, with no attendees (nobody is added to the account's contacts). ghost_owner
    (silent observer use cases): a token issued for the owner's own e-mail joins in Ghost mode (not shown to others).
    """
    tz = kit.timezone()
    body = {
        'meeting_name': title, 'agenda': title, 'passcode': passcode, **schedule_parts(starts_at_ms, tz), 'timezone': tz,
        'duration_hr': duration_min // 60, 'duration_min': duration_min % 60,
        'options': list(options) if options else ['ALLOW_GUEST'], 'is_show_portal': 0, 'send_calendar_invite': 0,
    }
    if ghost_owner:
        body['ghost_owner'] = 1
    data = post('api/v1.2/meeting/schedulemeeting', body)
    meeting = data.get('data') if isinstance(data.get('data'), dict) else {}
    return {'meetingId': str(meeting.get('meeting_id') or ''), 'passcode': str(meeting.get('passcode') or passcode)}


def join_token(meeting_id: str, user_id: str, name: str, email: str | None, host: bool, ui: dict | None = None,
               config: dict | None = None) -> str:
    """
    Generate JWT for an app user (no Meet Hour contact needed): the kit's own person id, name and e-mail, and the role
    the kit server decides (moderator for the host, participant for everyone else). The token is requested with the
    meeting owner's access token, which is what lets Meet Hour make an app user a moderator. Also sends the kit's
    Conference UI Settings (ui_config) and, when the kit uses its own, Config Settings (config).
    """
    body = {
        'meeting_id': meeting_id, 'app_user_id': user_id, 'app_user_name': name, 'app_user_email': email or '',
        'is_host': 1 if host else 0, 'role': 'moderator' if host else 'participant',
    }
    if ui:
        body['ui_config'] = ui
    if config:
        body['config'] = config
    return str(post('api/v1.2/getjwt', body).get('jwt') or '')


def observer_token(meeting_id: str, name: str, ui: dict, config: dict | None = None) -> str:
    """
    The silent observer's token (Generate JWT): app user "observer" with the meeting owner's own e-mail
    (MEETHOUR_USERNAME) as moderator. On a meeting scheduled with ghost_owner, Meet Hour marks this token GHOST_MODE
    (the observer is not shown); ui_config carries the read-only ghost toolbar.
    """
    body = {
        'meeting_id': meeting_id, 'app_user_id': 'observer', 'app_user_name': name, 'app_user_email': kit.username(),
        'is_host': 1, 'role': 'moderator', 'ui_config': ui,
    }
    if config:
        body['config'] = config
    return str(post('api/v1.2/getjwt', body).get('jwt') or '')


def _local_datetime(ms: int, tz: str) -> str:
    return timeutil.local(ms, tz).strftime('%Y-%m-%d %H:%M')


def schedule_webinar(title: str, starts_at_ms: int, duration_min: int) -> dict:
    tz = kit.timezone()
    data = post('api/v1.2/webinar/schedule', {
        'title': title, 'topic': title,
        'startAt': _local_datetime(starts_at_ms, tz), 'endAt': _local_datetime(starts_at_ms + duration_min * 60_000, tz),
        'timezone': tz,
    })
    meeting = data.get('meeting') if isinstance(data.get('meeting'), dict) else {}
    return {'meetingId': str(data.get('room') or meeting.get('meeting_id') or ''), 'passcode': ''}


def add_registrant(meeting_id: str, name: str, email: str) -> None:
    first, _, last = name.partition(' ')
    post('api/v1.2/webinar/registrants/create', {'meeting_id': meeting_id, 'first_name': first, 'last_name': last, 'email': email})


def webinar_token(meeting_id: str, host: bool, name: str, email: str | None, user_id: str) -> str:
    body = {'room': meeting_id, 'role': 'moderator' if host else 'visitor', 'name': name}
    if email is not None:
        body['email'] = email
    body['user_id'] = user_id
    return str(post('api/v1.2/webinar/token', body).get('jwt') or '')


def contacts() -> list[dict]:
    data = post('api/v1.2/customer/contacts', {'limit': 50, 'page': 1})
    found = data.get('contacts') if isinstance(data.get('contacts'), list) else []
    return [{
        'id': str(c.get('id') or ''),
        'name': ' '.join(str(x) for x in (c.get('first_name'), c.get('last_name')) if x),
        'email': str(c.get('email') or ''),
    } for c in found if isinstance(c, dict)]


def recordings() -> list[dict]:
    data = post('api/v1.2/customer/videorecordinglist', {'limit': 20, 'page': 1})
    out = []
    for key, found in data.items():
        if not (isinstance(key, str) and key.endswith('recordings') and isinstance(found, list)):
            continue
        for r in found:
            if isinstance(r, dict):
                out.append({
                    'name': str(r.get('recording_name') or r.get('name') or 'Recording'),
                    'date': str(r.get('recording_date') or ''),
                    'duration': str(r.get('duration') or ''),
                    'meetingId': str(r.get('meeting_id') or ''),
                })
    return out


def demo_token(role: str, name: str, meeting_id: str | None = None, lobby: bool = False, options: list | None = None,
               ui: dict | None = None, config: dict | None = None) -> dict:
    """Demo mode: a token for a short test meeting from the Meet Hour portal (no keys needed)."""
    body = {'role': role, 'name': name}
    if meeting_id is not None:
        body['meeting_id'] = meeting_id
    body['lobby'] = lobby
    if ui is not None:
        body['ui_config'] = ui
    if config is not None:
        body['config'] = config
    body['options'] = [o for o in (options or []) if o in DEMO_OPTIONS]
    status, data = _send(kit.demo_url(), body, {'Accept': 'application/json', 'User-Agent': USER_AGENT})
    if not 200 <= status < 300 or not isinstance(data, dict) or not data.get('success'):
        has_reason = isinstance(data, dict) and 'reason' in data
        reason = data['reason'] if has_reason else ('unavailable' if status == 404 and data is None else 'failed')
        # The portal's own reason text when it gives one (demo off, meeting ended); otherwise a plain sentence, not "Not Found.".
        message = data.get('message') if has_reason and isinstance(data.get('message'), str) and data.get('message') \
            else 'Demo meetings are not available right now.'
        raise MeetHourError(message, 404 if status == 404 and reason == 'unknown_meeting' else 503, reason, data)
    return {
        'meeting_id': str(data.get('meeting_id') or ''),
        'passcode': str(data.get('passcode') or ''),
        'jwt': str(data.get('jwt') or ''),
        'domain': str(data.get('domain') or ''),
        'api_key': None if data.get('api_key') is None else str(data['api_key']),
        'expires_at': str(data.get('expires_at') or ''),
        'starts_at': None if data.get('starts_at') is None else str(data['starts_at']),
    }


def sign(raw_body: bytes, secret: str) -> str:
    """Webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret."""
    return hmac.new(secret.encode('utf-8'), raw_body, hashlib.sha256).hexdigest()


def verify_signature(raw_body: bytes, signature: str | None, secret: str) -> bool:
    """Compared in constant time; no secret or no signature never matches."""
    if not signature or not signature.strip() or not secret or not signature.isascii():
        return False
    return hmac.compare_digest(sign(raw_body, secret), signature.strip().lower())


def join_url(domain: str, meeting_id: str, passcode: str, jwt: str) -> str:
    """This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token."""
    query = ({'pcode': passcode} if passcode else {}) | {'mt': jwt}
    return f"https://{domain}/{quote(meeting_id, safe='')}?{urlencode(query)}"
