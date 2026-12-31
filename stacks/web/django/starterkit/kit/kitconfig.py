"""
Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME / KIT_USE_CASE),
read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts), and the kit's
environment (contract/kit-api.md › Environment), read from the process environment when it is used.
"""
import json
import os
import re
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings

_cache: dict[str, tuple[tuple[int, int], object]] = {}
_HEX6 = re.compile(r'^#[0-9a-f]{6}$', re.I)


def _read_json(path: Path, required: bool):
    """A JSON file, read again only when it changed."""
    try:
        st = path.stat()
    except OSError:
        if required:
            raise RuntimeError(
                f'The theme catalog is missing ({path}). Kits come with it; in the starter kits repository run: '
                'node scripts/create-kit.mjs --in-place'
            )
        return {}
    stamp = (st.st_mtime_ns, st.st_size)
    hit = _cache.get(str(path))
    if hit and hit[0] == stamp:
        return hit[1]
    data = json.loads(path.read_text(encoding='utf-8'))
    _cache[str(path)] = (stamp, data)
    return data


def flush() -> None:
    """Forget the files read so far (tests, or after kit.config.json changed)."""
    _cache.clear()


def catalog() -> dict:
    return _read_json(Path(settings.KIT_CATALOG_PATH), True)


def kit_config() -> dict:
    """kit.config.json: theme, useCase, appName, brand (my-brand kits), conference (Studio choices)."""
    data = _read_json(Path(settings.KIT_CONFIG_PATH), False)
    return data if isinstance(data, dict) else {}


def env(name: str) -> str:
    return os.environ.get(name, '').strip()


def _find_theme(key: str):
    return next((t for t in catalog()['themes'] if t.get('key') == key), None)


def theme() -> dict:
    """The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes."""
    key = env('KIT_THEME') or kit_config().get('theme') or 'clinic'
    if key == 'my-brand':
        return _brand_theme(_find_theme('corporate') or catalog()['themes'][0])
    return _find_theme(key) or _find_theme('clinic')


def _hex(value: str):
    v = (value or '').strip()
    return v.lower() if _HEX6.match(v) else None


def _brand_theme(base: dict) -> dict:
    """
    "My brand": .env (KIT_BRAND_NAME, KIT_BRAND_PRIMARY, KIT_BRAND_ACCENT, KIT_BRAND_LOGO_URL, written by the Studio
    download) over kit.config.json "brand" over the corporate theme (texts, photo, icons). A KIT_BRAND_PRIMARY sets all
    the colours: primary_hover is the same colour and dark is it 55% of the way to black.
    """
    brand = kit_config().get('brand')
    brand = brand if isinstance(brand, dict) else {}
    brand_colors = brand.get('colors') if isinstance(brand.get('colors'), dict) else {}
    env_primary = _hex(env('KIT_BRAND_PRIMARY'))
    primary = env_primary or brand_colors.get('primary') or base['colors']['primary']
    accent = _hex(env('KIT_BRAND_ACCENT')) or brand_colors.get('accent') or base['colors']['accent']
    if env_primary:
        colors = {'primary': primary, 'primary_hover': primary, 'dark': mix_dark(primary), 'accent': accent, 'on_primary': '#ffffff'}
    else:
        colors = {**base['colors'], **brand_colors, 'accent': accent}
    env_logo = env('KIT_BRAND_LOGO_URL')
    logo = env_logo if env_logo.startswith('https://') else brand.get('logo')
    texts = brand.get('texts') if isinstance(brand.get('texts'), dict) else {}
    return {
        **base, **brand,
        'key': 'my-brand',
        'name': env('KIT_BRAND_NAME') or brand.get('name') or base['name'],
        'colors': colors,
        'logo': logo,
        'texts': {**base['texts'], **_strip_empty(texts)},
    }


def mix_dark(hex_color: str) -> str:
    """A colour 55% of the way to black (the brand's dark shade for footers and bands)."""
    n = int(hex_color[1:7], 16)
    return '#' + ''.join(f'{int(v * 0.45 + 0.5):02x}' for v in ((n >> 16) & 255, (n >> 8) & 255, n & 255))


def _strip_empty(values: dict) -> dict:
    return {k: v for k, v in values.items() if (len(v) > 0 if isinstance(v, (list, dict)) else v not in ('', None))}


def use_case() -> dict:
    cases = catalog()['useCases']
    key = env('KIT_USE_CASE') or kit_config().get('useCase') or theme().get('defaultUseCase') or 'telehealth'
    return cases.get(key) or cases['telehealth']


def app_name() -> str:
    config = kit_config()
    mine = (env('KIT_THEME') or config.get('theme')) == 'my-brand'
    brand = config.get('brand') if isinstance(config.get('brand'), dict) else {}
    brand_name = (env('KIT_BRAND_NAME') or brand.get('name')) if mine else None
    return str(env('KIT_APP_NAME') or config.get('appName') or brand_name or theme()['name'])


def text_vars() -> dict:
    """The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}."""
    u = use_case()
    return {
        'noun': u['session']['noun'],
        'nounPlural': u['session']['nounPlural'],
        'host': u['hostLabel'].lower(),
        'guest': u['guestLabel'].lower(),
    }


_VAR = re.compile(r'\{(\w+)\}')


def fill_with(text, values: dict) -> str:
    out = _VAR.sub(lambda m: str(values[m.group(1)]) if m.group(1) in values else m.group(0), '' if text is None else str(text))
    return out[:1].upper() + out[1:]


def fill(text, extra: dict | None = None) -> str:
    """Fill {noun}, {host}, {guest} ... in a text and start it with a capital letter."""
    return fill_with(text, {**text_vars(), **(extra or {})})


def session_kind() -> str:
    """Which session kind the use case's flow books."""
    return {'one_to_one': 'slot', 'queue': 'queue', 'group': 'group', 'webinar': 'webinar'}.get(use_case()['flow'], 'slot')


# ---- Environment ---------------------------------------------------------------------------------------------------

def mode() -> str:
    """live when the four Meet Hour account values are set, else demo."""
    keys = ('MEETHOUR_CLIENT_ID', 'MEETHOUR_CLIENT_SECRET', 'MEETHOUR_USERNAME', 'MEETHOUR_PASSWORD')
    return 'live' if all(env(k) for k in keys) else 'demo'


def client_id() -> str:
    return env('MEETHOUR_CLIENT_ID')


def client_secret() -> str:
    return env('MEETHOUR_CLIENT_SECRET')


def username() -> str:
    return env('MEETHOUR_USERNAME')


def password() -> str:
    return env('MEETHOUR_PASSWORD')


def api_key() -> str:
    return env('MEETHOUR_API_KEY')


def webhook_secret() -> str:
    return env('MEETHOUR_WEBHOOK_SECRET') or ('demo-secret' if mode() == 'demo' else '')


def api_base() -> str:
    return (env('MEETHOUR_API_BASE') or 'https://api.meethour.io').rstrip('/')


def domain() -> str:
    return env('MEETHOUR_CONFERENCE_DOMAIN') or 'meethour.io'


def sdk_release() -> str:
    return env('MEETHOUR_SDK_RELEASE') or 'v2.4.6'


def demo_url() -> str:
    return env('MEETHOUR_DEMO_TOKEN_URL') or 'https://api.meethour.io/api/v1.2/starter-kits/demo/token'


def host_code() -> str:
    """The host code (HOST_ACCESS_CODE); "demo" in demo mode when empty; required in live mode."""
    return env('HOST_ACCESS_CODE') or ('demo' if mode() == 'demo' else '')


def timezone() -> str:
    tz = env('KIT_TIMEZONE') or 'UTC'
    try:
        ZoneInfo(tz)
        return tz
    except (ZoneInfoNotFoundError, ValueError):
        return 'UTC'


def join_early_minutes() -> int:
    try:
        return int(float(env('KIT_JOIN_EARLY_MINUTES') or 10))
    except ValueError:
        return 10


def public_url() -> str:
    """The kit's public address; empty = the address of the request (phones and emulators reach it by their own)."""
    return env('KIT_PUBLIC_URL').rstrip('/')


def origin(request) -> str:
    """KIT_PUBLIC_URL, else the address the request came in on (absolute links: the theme photo, Stripe's way back)."""
    return public_url() or f'{request.scheme}://{request.get_host()}'
