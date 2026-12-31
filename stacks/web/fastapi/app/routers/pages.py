"""
The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard,
with the use case's features: the payment step (paid bookings), the shop (products), Observe silently (quality review).
Each page gets its texts here (the #kit-data JSON); public/js/*.js does the rest with the kit API.
"""
import os
from datetime import date

import jinja2
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.templating import Jinja2Templates

from .. import kitconfig as kit
from .. import theme as theme_css
from ..icons import svg

router = APIRouter(include_in_schema=False, default_response_class=HTMLResponse)
PUBLIC = kit.ROOT / 'public'

# Currencies without minor units (Stripe's zero-decimal currencies) and the symbols the shop writes prices with.
ZERO_DECIMAL = {'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'}
SYMBOLS = {'USD': '$', 'EUR': '€', 'GBP': '£', 'INR': '₹', 'JPY': '¥', 'AUD': 'A$', 'CAD': 'CA$', 'NZD': 'NZ$', 'SGD': 'S$',
           'HKD': 'HK$', 'BRL': 'R$', 'MXN': 'MX$'}


def money(amount: int, currency: str) -> str:
    """An amount in minor units (cents) as text ("$32.00", "¥500", "12.00 CHF"). The page scripts format the rest."""
    c = currency.upper()
    n = f'{amount:,}' if c in ZERO_DECIMAL else f'{amount / 100:,.2f}'
    return f'{SYMBOLS[c]}{n}' if c in SYMBOLS else f'{n} {c}'


def asset(path: str) -> str:
    """Root-relative URL of a file in public/, with its modification time so browsers fetch a changed file again."""
    try:
        return f"/{path.lstrip('/')}?v={int(os.stat(PUBLIC / path.lstrip('/')).st_mtime)}"
    except OSError:
        return '/' + path.lstrip('/')


def layout(request: Request) -> dict:
    """The page frame (templates/layout.html): brand, links, theme colours (light and dark), helpers for the templates."""
    t = kit.theme()
    u = kit.use_case()
    return {
        'appName': kit.app_name(),
        'kitTheme': t,
        'kitUseCase': u,
        'mode': kit.mode(),
        'themeCss': theme_css.css(t),
        'description': t['texts'].get('text2') or t.get('summary') or '',
        'bookLink': 'book' in u['pages'] or u['flow'] == 'queue',
        'bookLabel': kit.fill(u['copy']['cta'] if u['flow'] == 'queue' else u['copy']['book']['title']),
        'year': date.today().year,
        'fill': kit.fill,
        'icon': svg,
        'money': money,
        'asset': asset,
    }


_env = jinja2.Environment(loader=jinja2.FileSystemLoader(kit.ROOT / 'app' / 'templates'), autoescape=True,
                          trim_blocks=True, lstrip_blocks=True)
_env.policies['json.dumps_kwargs'] = {'sort_keys': False, 'ensure_ascii': False}  # |tojson keeps the field order
templates = Jinja2Templates(env=_env, context_processors=[layout])


def render(request: Request, name: str, status_code: int = 200, **context) -> HTMLResponse:
    return templates.TemplateResponse(request, name, context, status_code=status_code)


def _pay_page() -> dict:
    """What the waiting room and the meeting page need for the payment step (paid bookings)."""
    if not kit.paid_bookings():
        return {'pay': None, 'payments': None}
    return {'pay': kit.use_case()['copy'].get('pay') or {}, 'payments': kit.payments(), 'icons': {'pay': svg('credit-card', 22)}}


def _shop() -> dict | None:
    """The shop panel (payment.mode "products": live shopping, fundraising), or None."""
    products = kit.products()
    if not products:
        return None
    u = kit.use_case()
    return {'products': products, 'copy': u['copy'].get('shop') or {}, 'pay': u['copy'].get('pay') or {},
            'provider': kit.payment_provider(), 'vars': kit.text_vars()}


@router.get('/')
def home(request: Request):
    u = kit.use_case()
    t = kit.theme()
    photo = str(t.get('photo') or '')
    return render(request, 'home.html', t=t, u=u, shop=_shop(),
                  photo=photo if photo.startswith(('http://', 'https://')) else '/' + photo.lstrip('/'),
                  cta='/book' if u['flow'] == 'queue' or 'book' in u['pages'] else '/host')


@router.get('/book')
def book(request: Request):
    u = kit.use_case()
    copy = u['copy']['book']
    return render(request, 'book.html', title='Book', flow=u['flow'], copy=copy,
                  picker=u['flow'] in ('one_to_one', 'group', 'webinar'),
                  heading=kit.fill(u['copy']['cta'] if u['flow'] == 'queue' else copy['title']),
                  page={'flow': u['flow'], 'copy': copy, 'vars': kit.text_vars(), 'timezone': kit.timezone()})


@router.get('/visit/{booking_id}/waiting')
def waiting(request: Request, booking_id: str):
    u = kit.use_case()
    copy = {**u['copy']['waiting'], 'done': u['copy']['book'].get('done', ''), 'doneText': u['copy']['book'].get('doneText', '')}
    # Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
    demo_note = (u['copy'].get('demo') or {}).get('booked') if kit.mode() == 'demo' else None
    return render(request, 'waiting.html', title='Waiting room', page={
        'id': booking_id, 'admit': bool(u['admit']), 'flow': u['flow'], 'copy': copy, 'vars': kit.text_vars(),
        'timezone': kit.timezone(), 'demoNote': demo_note, **_pay_page()})


@router.get('/visit/{booking_id}')
def visit(request: Request, booking_id: str):
    return render(request, 'visit.html', title='Video call', shop=_shop(), page={
        'id': booking_id, 'role': 'guest', 'copy': kit.use_case()['copy']['visit'], 'vars': kit.text_vars(),
        'timezone': kit.timezone(), **_pay_page()})


@router.get('/host')
def host(request: Request):
    u = kit.use_case()
    c = kit.theme()['colors']
    plan = str(u.get('plan') or 'developer')
    copy = u['copy']
    return render(request, 'host.html', title='Host dashboard', page={
        'title': kit.fill(copy['host']['title']), 'flow': u['flow'], 'admit': bool(u['admit']), 'copy': copy['host'],
        'vars': kit.text_vars(), 'timezone': kit.timezone(), 'hint': kit.host_code() if kit.mode() == 'demo' else None,
        'hostLabel': u['hostLabel'], 'guestLabel': u['guestLabel'], 'session': u['session'], 'live': kit.mode() == 'live',
        'colors': {'primary': c['primary'], 'dark': c['dark'], 'accent': c['accent']},
        # Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
        'plan': plan, 'planBadge': (copy.get('plan') or {}).get('webinar') if plan == 'webinar' else None,
        'paidBookings': kit.paid_bookings(), 'pay': copy.get('pay'), 'payProvider': kit.payment_provider() if kit.payment() else None,
        'shop': copy.get('shop') if kit.products() else None,
        'observer': copy.get('observer') if u.get('observer') else None,
        # Live mode: sessions whose Meet Hour meeting is scheduled say so.
        'scheduledLabel': (copy.get('demo') or {}).get('scheduled') or 'Scheduled on Meet Hour',
    })


@router.get('/host/session/{session_id}')
def host_session(request: Request, session_id: str):
    u = kit.use_case()
    return render(request, 'host_session.html', title='Host', page={
        'id': session_id, 'role': 'host', 'hostLabel': u['hostLabel'], 'vars': kit.text_vars(), 'copy': {}})


@router.get('/host/session/{session_id}/observe')
def host_observe(request: Request, session_id: str):
    """The host's silent observer view of a session (use cases with observer: true)."""
    u = kit.use_case()
    if not u.get('observer'):
        raise HTTPException(404)
    observer = u['copy'].get('observer') or {}
    return render(request, 'host_session.html', title=observer.get('title') or 'Observing', page={
        'id': session_id, 'role': 'observer', 'hostLabel': u['hostLabel'], 'vars': kit.text_vars(), 'copy': {},
        'observer': observer, 'icons': {'observer': svg('eye-off', 20)}})


def not_found(request: Request) -> HTMLResponse:
    """The themed 404 page (app/main.py answers unknown pages with it)."""
    return render(request, '404.html', status_code=404, title='Not found')
