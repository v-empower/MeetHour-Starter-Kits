"""
How this kit's meetings look and behave, in Meet Hour's own terms:
 - ui: Conference UI Settings (Dashboard › Conference UI Settings): TOOLBAR_BUTTONS, colours, logo, tours ...
   Sent as ui_config with every join token; Meet Hour merges it on top of the account's saved Conference UI Settings.
 - config: Config Settings (Dashboard › Config Settings): pre-join page, e-mail field, video quality, start muted ...
   Sent as config only when the kit uses its own (configSource "kit"): Meet Hour then uses it instead of the
   account's saved Config Settings for that token. With "account" the account's Config Settings apply.
 - meetingOptions: Schedule Meeting options (whiteboard, breakout rooms, lobby ...).
Layers, last wins: use case preset → theme colours → kit.config.json conference (account snapshot, then ui/config)
→ the host dashboard's Meeting settings (saved in the settings table).
"""
import re

from . import kitconfig as kit
from . import store

_HEX = re.compile(r'^#[0-9a-f]{6}$', re.I)

# The silent observer's read-only toolbar (contract › Silent observer): no microphone, camera, chat or sharing.
GHOST_TOOLBAR = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality']


def _obj(value) -> dict:
    return value if isinstance(value, dict) else {}


def _list(value):
    return value if isinstance(value, list) else None


def _first(*values):
    """The first value that is not None (JavaScript's ??)."""
    return next((v for v in values if v is not None), None)


def theme_ui() -> dict:
    """The theme's colours as Conference UI Settings."""
    c = kit.theme()['colors']
    out = {'THEME_STYLE': 'solid'}
    if _HEX.match(str(c.get('primary') or '')):
        out['BRAND_WATERMARK_BACKGROUND'] = c['primary']
        out['ACCENT1_COLOR'] = c['primary']
    if _HEX.match(str(c.get('dark') or '')):
        out['SECONDARY_COLOR'] = c['dark']
    if _HEX.match(str(c.get('accent') or '')):
        out['ACCENT2_COLOR'] = c['accent']
    return out


def settings() -> dict:
    """The effective settings for the next join: { toolbar, ui, config, meetingOptions, themeColors, configSource }."""
    preset = kit.use_case()['conference']
    own = _obj(kit.kit_config().get('conference'))
    account = _obj(own.get('account'))
    host = _obj(store.setting('conference'))

    theme_colors = bool(_first(host.get('themeColors'), own.get('themeColors'), True))
    ui = {**_obj(preset.get('ui')), 'APP_NAME': kit.app_name()[:60]}
    if theme_colors:
        ui.update(theme_ui())
    logo = kit.theme().get('logo')
    if isinstance(logo, str) and logo.startswith('https://'):
        ui['DEFAULT_LOGO_URL'] = logo
    ui.update(_obj(account.get('ui')))
    ui.update(_obj(own.get('ui')))

    toolbar = _first(
        _list(host.get('toolbar')),
        _list(_obj(own.get('ui')).get('TOOLBAR_BUTTONS')),
        _list(_obj(account.get('ui')).get('TOOLBAR_BUTTONS')),
        preset['toolbar'],
    )
    ui.pop('TOOLBAR_BUTTONS', None)

    config = {**_obj(preset.get('config')), **_obj(account.get('config')), **_obj(own.get('config')), **_obj(host.get('config'))}

    # Demo meetings always use the kit's Config Settings; live meetings follow the host's choice (default: the kit's
    # when kit.config.json sets any, else the account's saved Config Settings).
    if kit.mode() == 'demo':
        config_source = 'kit'
    else:
        has_own = own.get('config') is not None or account.get('config') is not None
        config_source = host.get('configSource') or ('kit' if has_own else 'account')

    return {
        'toolbar': _valid(toolbar),
        'ui': ui,
        'config': config,
        'meetingOptions': list(preset.get('meeting_options') or []),
        'themeColors': theme_colors,
        'configSource': config_source,
    }


def for_observer(s: dict | None = None) -> dict:
    """The settings for the silent observer: the ghost toolbar (sent as ui_config.TOOLBAR_BUTTONS too)."""
    return {**(s or settings()), 'toolbar': list(GHOST_TOOLBAR)}


def ui_config(s: dict | None = None) -> dict:
    """ui_config for Generate JWT, the observer's token and the demo token. applyMeetingSettings "true": the meeting
    applies the token's settings (TOOLBAR_BUTTONS among them); native apps take their toolbar only from the token, and
    only with it."""
    s = s or settings()
    return {**s['ui'], 'applyMeetingSettings': 'true', 'TOOLBAR_BUTTONS': s['toolbar']}


def config_for(s: dict | None = None) -> dict | None:
    """config for Generate JWT, or None to keep the account's Config Settings."""
    s = s or settings()
    return s['config'] if s['configSource'] == 'kit' and s['config'] else None


def feature_flags(s: dict | None = None) -> dict:
    """Feature flags for the mobile SDKs, from the toolbar and config. Only flags the published SDKs act on: chat,
    raise-hand and close-captions are left out because the mobile meeting ignores them (its toolbar comes from the
    token's ui_config.TOOLBAR_BUTTONS instead)."""
    s = s or settings()
    toolbar = s['toolbar']
    return {
        'invite.enabled': 'invite' in toolbar,
        'recording.enabled': 'recording' in toolbar,
        'live-streaming.enabled': 'livestreaming' in toolbar,
        'tile-view.enabled': 'tileview' in toolbar,
        'video-share.enabled': 'sharedvideo' in toolbar,
        'toolbox.enabled': len(toolbar) > 0,
        'prejoinpage.enabled': s['config'].get('prejoinPageEnabled') is not False,
        'welcomepage.enabled': False,
    }


def for_join(s: dict | None = None) -> dict:
    """What the SDKs and the mobile apps get with a join: { toolbar, config, featureFlags }."""
    s = s or settings()
    return {'toolbar': s['toolbar'], 'config': dict(s['config']), 'featureFlags': feature_flags(s)}


def _valid(toolbar: list) -> list:
    """Keep only toolbar buttons Meet Hour knows (kit/catalog.json › conference.toolbar), in the given order."""
    known = {t['value'] for t in kit.catalog()['conference']['toolbar']}
    return [v for v in toolbar if isinstance(v, str) and v in known]


def _number(v) -> float:
    if isinstance(v, bool):
        return 0.0
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def save_host_choice(data: dict) -> dict:
    """Save the host's Meeting settings; unknown buttons, options and values are dropped."""
    clean: dict = {}
    if isinstance(data.get('toolbar'), list):
        clean['toolbar'] = _valid([v if isinstance(v, str) else '' for v in data['toolbar']])
    if isinstance(data.get('themeColors'), bool):
        clean['themeColors'] = data['themeColors']
    if data.get('configSource') in ('kit', 'account'):
        clean['configSource'] = data['configSource']
    if isinstance(data.get('config'), dict):
        given = data['config']
        clean['config'] = {}
        for o in kit.catalog()['conference']['configOptions']:
            key = o['key']
            if key not in given:
                continue
            v = given[key]
            if o['kind'] == 'bool':
                clean['config'][key] = v is True or v == 'true'
            elif o['kind'] == 'int':
                clean['config'][key] = int(max(o.get('min', 0), min(o.get('max', 100), _number(v))))
            elif o['kind'] == 'enum' and isinstance(v, (str, int, float)) and not isinstance(v, bool) and str(v) in (o.get('values') or []):
                clean['config'][key] = str(v)
    store.set_setting('conference', clean)
    return settings()


def reset_host_choice() -> dict:
    """Back to the use case preset (and kit.config.json)."""
    store.forget_setting('conference')
    return settings()
