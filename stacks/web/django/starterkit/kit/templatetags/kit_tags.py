"""Template helpers: Feather icons, asset URLs that change with the file, and filled kit texts."""
import json
from pathlib import Path

from django import template
from django.conf import settings
from django.utils.html import escape
from django.utils.safestring import mark_safe

from .. import kitconfig as kit

register = template.Library()
_icons: dict | None = None


@register.simple_tag
def icon(name: str, size: int = 22, label: str | None = None) -> str:
    """
    A Feather icon, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
    icons/feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com).
    """
    global _icons
    if _icons is None:
        _icons = json.loads(Path(settings.KIT_ICONS_PATH).read_text(encoding='utf-8'))
    key = name if name in _icons else 'circle'
    a11y = (f'aria-hidden="false" focusable="false" role="img" aria-label="{escape(label)}"' if label is not None
            else 'aria-hidden="true" focusable="false"')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{int(size)}" height="{int(size)}" viewBox="0 0 24 24" fill="none" '
           f'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-{escape(key)}" '
           f'{a11y}>{_icons.get(key, "")}</svg>')
    return mark_safe(f'<span style="display:inline-flex;line-height:0">{svg}</span>')


@register.simple_tag
def asset(path: str) -> str:
    """Root-relative URL of a file in public/, with its modification time so browsers fetch a changed file again."""
    file = Path(settings.WHITENOISE_ROOT) / path.lstrip('/')
    try:
        return f"/{path.lstrip('/')}?v={int(file.stat().st_mtime)}"
    except OSError:
        return '/' + path.lstrip('/')


@register.filter
def fill(text) -> str:
    """Fill {noun}, {host}, {guest} ... in a kit text and start it with a capital letter."""
    return kit.fill(text)
