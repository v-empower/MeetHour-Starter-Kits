"""The page frame (templates/kit/layout.html): brand, links, theme colours (light and dark), footer."""
from . import kitconfig as kit
from . import theme


def layout(request) -> dict:
    t = kit.theme()
    u = kit.use_case()
    return {
        'appName': kit.app_name(),
        'kitTheme': t,
        'kitUseCase': u,
        'mode': kit.mode(),
        'themeCss': theme.css(t),
        'description': (t['texts'].get('text2') or '') or t.get('summary') or '',
        'bookLink': 'book' in u['pages'] or u['flow'] == 'queue',
        'bookLabel': kit.fill(u['copy']['cta'] if u['flow'] == 'queue' else u['copy']['book']['title']),
        # White-label kits show no Meet Hour credit.
        'whiteLabel': bool(u.get('whiteLabel')),
    }
