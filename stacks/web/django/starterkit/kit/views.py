"""
The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard. Each
page gets its texts here (the #kit-data JSON); public/js/*.js does the rest with the kit API.
"""
from django.shortcuts import render

from . import kitconfig as kit
from . import payments as pay
from .templatetags.kit_tags import icon


def _shop(request) -> dict | None:
    """The shop's texts for use cases that sell products (live shopping) or take gifts (fundraising)."""
    p = pay.config(kit.origin(request))
    if not p or p['mode'] != 'products':
        return None
    u = kit.use_case()
    return {'copy': u['copy'].get('shop') or {}, 'pay': u['copy'].get('pay') or {}, 'provider': p['provider'],
            'iconSvg': str(icon('heart' if u['key'] == 'fundraising' else 'shopping-bag'))}


def home(request):
    u = kit.use_case()
    t = kit.theme()
    photo = str(t.get('photo') or '')
    shop = _shop(request)
    return render(request, 'kit/home.html', {
        'theme': t,
        'useCase': u,
        'page': {'shop': shop} if shop else None,
        'photo': photo if photo.startswith(('http://', 'https://')) else '/' + photo.lstrip('/'),
        'cta': '/book' if u['flow'] == 'queue' or 'book' in u['pages'] else '/host',
        'ctaText': kit.fill(u['copy']['cta']),
        'features': _cards(t['texts']['features'], t.get('featureIcons'), 'check'),
        'steps': [{'no': i + 1, 'title': kit.fill(a), 'text': kit.fill(b)} for i, (a, b) in enumerate(u['copy']['steps'])],
        'videoFeatures': _cards(t['texts']['videofeatures'], t.get('videoFeatureIcons'), 'video'),
    })


def _cards(pairs: list, icons: list | None, default: str) -> list[dict]:
    """The theme's [title, text] pairs with their Feather icon names."""
    icons = icons or []
    return [{'icon': icons[i] if i < len(icons) else default, 'title': a, 'text': b} for i, (a, b) in enumerate(pairs)]


def book(request):
    u = kit.use_case()
    copy = u['copy']['book']
    return render(request, 'kit/book.html', {
        'title': 'Book',
        'flow': u['flow'],
        'picker': u['flow'] in ('one_to_one', 'group', 'webinar'),
        'heading': kit.fill(u['copy']['cta'] if u['flow'] == 'queue' else copy['title']),
        'intro': kit.fill(copy.get('intro') or ''),
        'slotsTitle': kit.fill(copy.get('slots') or ''),
        'sessionsTitle': kit.fill(kit.text_vars()['nounPlural']),
        'nameLabel': kit.fill(copy.get('name') or 'Your name'),
        'emailLabel': kit.fill(copy.get('email') or 'E-mail'),
        'notesLabel': kit.fill(copy['notes']) if copy.get('notes') else '',
        'submit': kit.fill(copy.get('submit') or 'Book'),
        'timezone': kit.timezone(),
        'page': {'flow': u['flow'], 'copy': copy, 'vars': kit.text_vars(), 'timezone': kit.timezone()},
    })


def waiting(request, booking_id):
    u = kit.use_case()
    copy = {**u['copy']['waiting'], 'done': u['copy']['book'].get('done', ''), 'doneText': u['copy']['book'].get('doneText', '')}
    return render(request, 'kit/waiting.html', {
        'title': 'Waiting room',
        'page': {'id': booking_id, 'admit': bool(u['admit']), 'flow': u['flow'], 'copy': copy, 'vars': kit.text_vars(), 'timezone': kit.timezone(),
                 'payments': pay.config(kit.origin(request)), 'payCopy': u['copy'].get('pay') or {},
                 'demoNote': (u['copy'].get('demo') or {}).get('booked') if kit.mode() == 'demo' else None},
    })


def visit(request, booking_id):
    return render(request, 'kit/visit.html', {
        'title': 'Video call',
        'noun': kit.text_vars()['noun'],
        'page': {'id': booking_id, 'role': 'guest', 'copy': kit.use_case()['copy']['visit'], 'vars': kit.text_vars(), 'shop': _shop(request)},
    })


def host(request):
    u = kit.use_case()
    c = kit.theme()['colors']
    return render(request, 'kit/host.html', {
        'title': 'Host dashboard',
        'page': {
            'title': kit.fill(u['copy']['host']['title']), 'flow': u['flow'], 'admit': bool(u['admit']), 'copy': u['copy']['host'],
            'vars': kit.text_vars(), 'timezone': kit.timezone(), 'hint': kit.host_code() if kit.mode() == 'demo' else None,
            'hostLabel': u['hostLabel'], 'guestLabel': u['guestLabel'], 'session': u['session'], 'live': kit.mode() == 'live',
            'colors': {'primary': c['primary'], 'dark': c['dark'], 'accent': c['accent']},
            'sells': (pay.payment() or {}).get('mode') == 'products', 'observer': bool(u.get('observer')),
            'planBadge': (u['copy'].get('plan') or {}).get('webinar') if u.get('plan') == 'webinar' else None,
            'scheduledLabel': (u['copy'].get('demo') or {}).get('scheduled'),
            'shopCopy': u['copy'].get('shop') or {}, 'payCopy': u['copy'].get('pay') or {}, 'observerCopy': u['copy'].get('observer') or {},
        },
    })


def host_session(request, session_id):
    u = kit.use_case()
    return render(request, 'kit/host_session.html', {
        'title': 'Host',
        'page': {'id': session_id, 'role': 'host', 'hostLabel': u['hostLabel'], 'vars': kit.text_vars(), 'copy': {},
                 'observerCopy': u['copy'].get('observer') or {}},
    })


def not_found(request, exception=None, rest=''):
    """Unknown page: the themed 404."""
    return render(request, 'kit/404.html', {'title': 'Not found'}, status=404)
