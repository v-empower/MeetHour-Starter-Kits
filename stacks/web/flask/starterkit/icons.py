"""
Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
icons/feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com).
"""
import json
from functools import lru_cache
from pathlib import Path

from markupsafe import Markup, escape


@lru_cache(maxsize=1)
def _icons() -> dict:
    return json.loads((Path(__file__).parent / 'icons' / 'feather.json').read_text(encoding='utf-8'))


def svg(name: str, size: int = 22, label: str | None = None) -> Markup:
    icons = _icons()
    key = name if name in icons else 'circle'
    a11y = (f'aria-hidden="false" focusable="false" role="img" aria-label="{escape(label)}"' if label is not None
            else 'aria-hidden="true" focusable="false"')
    markup = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{int(size)}" height="{int(size)}" viewBox="0 0 24 24" fill="none" '
              f'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-{escape(key)}" '
              f'{a11y}>{icons.get(key, "")}</svg>')
    return Markup(f'<span style="display:inline-flex;line-height:0">{markup}</span>')
