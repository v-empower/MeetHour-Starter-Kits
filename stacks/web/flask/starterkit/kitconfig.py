"""
Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME / KIT_USE_CASE),
read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts), and the kit's
environment (contract/kit-api.md › Environment), read from the process environment when it is used. Empty values fall
back to the defaults here.
"""
import json
import os
import re
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

# The stack folder (web/ in a kit): kit/catalog.json and kit.config.json are written there by the kit generator.
ROOT = Path(__file__).resolve().parent.parent
CATALOG_PATH = ROOT / 'kit' / 'catalog.json'
CONFIG_PATH = ROOT / 'kit.config.json'

_cache: dict[str, tuple[tuple[int, int], object]] = {}
_HEX6 = re.compile(r'^#[0-9a-f]{6}$', re.I)
_CURRENCY = re.compile(r'^[A-Z]{3}$')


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


def catalog() -> dict:
    return _read_json(Path(CATALOG_PATH), True)


def kit_config() -> dict:
    """kit.config.json: theme, useCase, appName, brand (my-brand kits), conference (Studio choices), products."""
    data = _read_json(Path(CONFIG_PATH), False)
    return data if isinstance(data, dict) else {}


def env(name: str) -> str:
    return os.environ.get(name, '').strip()


def _obj(value) -> dict:
    return value if isinstance(value, dict) else {}


# ---- Theme and use case ----------------------------------------------------------------------------------------------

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
    brand = _obj(kit_config().get('brand'))
    brand_colors = _obj(brand.get('colors'))
    env_primary = _hex(env('KIT_BRAND_PRIMARY'))
    primary = env_primary or brand_colors.get('primary') or base['colors']['primary']
    accent = _hex(env('KIT_BRAND_ACCENT')) or brand_colors.get('accent') or base['colors']['accent']
    if env_primary:
        colors = {'primary': primary, 'primary_hover': primary, 'dark': mix_dark(primary), 'accent': accent, 'on_primary': '#ffffff'}
    else:
        colors = {**base['colors'], **brand_colors, 'accent': accent}
    env_logo = env('KIT_BRAND_LOGO_URL')
    logo = env_logo if env_logo.startswith('https://') else brand.get('logo')
    return {
        **base, **brand,
        'key': 'my-brand',
        'name': env('KIT_BRAND_NAME') or brand.get('name') or base['name'],
        'colors': colors,
        'logo': logo,
        'texts': {**base['texts'], **_strip_empty(_obj(brand.get('texts')))},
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
    brand_name = (env('KIT_BRAND_NAME') or _obj(config.get('brand')).get('name')) if mine else None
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


def fill(text, extra: dict | None = None) -> str:
    """Fill {noun}, {host}, {guest} ... in a text and start it with a capital letter."""
    values = {**text_vars(), **(extra or {})}
    out = _VAR.sub(lambda m: str(values[m.group(1)]) if m.group(1) in values else m.group(0), '' if text is None else str(text))
    return out[:1].upper() + out[1:]


def session_kind() -> str:
    """Which session kind the use case's flow books."""
    return {'one_to_one': 'slot', 'queue': 'queue', 'group': 'group', 'webinar': 'webinar'}.get(use_case()['flow'], 'slot')


# ---- Environment -----------------------------------------------------------------------------------------------------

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
    """KIT_PUBLIC_URL without the trailing slash, or '' when not set."""
    return env('KIT_PUBLIC_URL').rstrip('/')


# ---- Payments (contract › Use case features › Payments) ----------------------------------------------------------

def stripe_secret() -> str:
    return env('STRIPE_SECRET_KEY')


def stripe_webhook_secret() -> str:
    return env('STRIPE_WEBHOOK_SECRET')


def payment_provider() -> str:
    """stripe with STRIPE_SECRET_KEY, else test (the Pay button marks it paid, nothing is charged)."""
    return 'stripe' if stripe_secret() else 'test'


def payment() -> dict | None:
    """The use case's payment with the .env overrides ({ mode, price, currency, label }), or None when it takes none."""
    p = use_case().get('payment')
    if not isinstance(p, dict) or p.get('mode') not in ('booking', 'products'):
        return None
    if p['mode'] == 'products':
        first = (products() or [{}])[0]
        return {'mode': 'products', 'price': None, 'currency': first.get('currency'), 'label': None}
    price = env('KIT_PRICE')
    currency = env('KIT_CURRENCY').upper()
    return {
        'mode': 'booking',
        'price': int(price) if price.isascii() and price.isdigit() and int(price) > 0 else max(0, int(p.get('price') or 0)),
        'currency': currency if _CURRENCY.match(currency) else str(p.get('currency') or 'USD').upper(),
        'label': str(p.get('label') or 'Booking'),
    }


def payments() -> dict | None:
    """GET /api/kit/config › payments: { provider, mode, price, currency, label }, or None."""
    p = payment()
    return None if p is None else {'provider': payment_provider(), **p}


def paid_bookings() -> bool:
    """Paid bookings: a new booking is unpaid until the guest pays."""
    p = payment()
    return bool(p and p['mode'] == 'booking' and p['price'] > 0)


def products() -> list[dict]:
    """The products for sale (payment.mode "products"): kit.config.json "products" replaces the use case's list."""
    u = use_case()
    if _obj(u.get('payment')).get('mode') != 'products':
        return []
    own = kit_config().get('products')
    rows = own if isinstance(own, list) else (u.get('products') or [])
    out = []
    for p in rows:
        if not isinstance(p, dict):
            continue
        pid = str(p.get('id')).strip() if isinstance(p.get('id'), (str, int)) and not isinstance(p.get('id'), bool) else ''
        try:
            price = int(float(p.get('price')))
        except (TypeError, ValueError):
            price = 0
        if not pid or price <= 0:
            continue
        currency = str(p.get('currency') or '').upper() if isinstance(p.get('currency'), str) else ''
        image = str(p.get('imageUrl') or p.get('image') or '')
        out.append({
            'id': pid[:64],
            'name': str(p.get('name') or pid)[:120],
            'description': str(p.get('description') or '')[:300],
            'price': price,
            'currency': currency if _CURRENCY.match(currency) else 'USD',
            'imageUrl': image if image.startswith(('https://', '/')) else '',
        })
    return out
