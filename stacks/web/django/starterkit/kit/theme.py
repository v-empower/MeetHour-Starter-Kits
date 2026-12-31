"""
Theme tokens (light and dark) from the dashboard theme palette, used as CSS variables by templates/kit/layout.html.
The same colour maths as the other kit stacks (web/lib/theme.ts, mobile/src/theme.ts, mobile/lib/theme.dart), so web
and mobile look alike.
"""
import math
import re

_LEADING_HEX = re.compile(r'^[0-9a-f]+', re.I)
_SAFE = re.compile(r'^#[0-9a-f]{3,8}$', re.I)


def _round(v: float) -> int:
    # Math.round: halves go up (Python's round() would go to the even number).
    return math.floor(v + 0.5)


def hex_to_rgb(hex_color) -> list[int]:
    h = str(hex_color or '').replace('#', '', 1).strip()
    if len(h) == 3:
        h = ''.join(c + c for c in h)
    # Like parseInt(h.slice(0, 6), 16): the leading hex digits count, anything else gives black.
    m = _LEADING_HEX.match(h[:6])
    if not m:
        return [0, 0, 0]
    n = int(m.group(0), 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]


def rgb_to_hex(rgb) -> str:
    return '#' + ''.join(f'{max(0, min(255, _round(v))):02x}' for v in rgb)


def mix(a: str, b: str, amount: float) -> str:
    """Mix colour a with b; amount 0 = a, 1 = b."""
    x, y = hex_to_rgb(a), hex_to_rgb(b)
    return rgb_to_hex([x[i] + (y[i] - x[i]) * amount for i in range(3)])


def luminance(hex_color: str) -> float:
    """WCAG relative luminance."""
    def channel(v: int) -> float:
        s = v / 255
        return s / 12.92 if s <= 0.03928 else ((s + 0.055) / 1.055) ** 2.4

    r, g, b = (channel(v) for v in hex_to_rgb(hex_color))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    l1, l2 = sorted((luminance(a), luminance(b)), reverse=True)
    return (l1 + 0.05) / (l2 + 0.05)


def readable_on(color: str, text: str, ratio: float = 4.5) -> str:
    """Darken (towards black) until text on the colour reaches the contrast ratio."""
    c = color
    i = 0
    while i < 20 and contrast(c, text) < ratio:
        c = mix(c, '#000000', 0.08)
        i += 1
    return c


def safe(color) -> str:
    """A colour as written when it is a hex colour, else normalised to one (it goes into a <style> element)."""
    return str(color) if _SAFE.match(str(color or '')) else rgb_to_hex(hex_to_rgb(color))


def tokens(theme: dict) -> dict:
    colors = theme['colors']
    primary, dark = colors['primary'], colors['dark']
    on_primary = '#ffffff'
    light = {
        '--primary': readable_on(primary, on_primary, 4.5),
        '--primary-hover': readable_on(colors['primary_hover'], on_primary, 4.5),
        '--on-primary': on_primary,
        '--accent': safe(colors['accent']),
        '--brand-dark': safe(dark),
        '--link': readable_on(primary, '#ffffff', 4.5),
        '--bg': '#ffffff',
        '--surface': mix(primary, '#ffffff', 0.94),
        '--card': '#ffffff',
        '--text': '#0f172a',
        '--muted': '#475569',
        '--border': mix(primary, '#e2e8f0', 0.8),
        '--band-bg': readable_on(dark, '#ffffff', 7),
        '--band-text': '#ffffff',
        '--band-muted': mix(primary, '#ffffff', 0.82),
    }
    dark_bg = mix(dark, '#000000', 0.55)
    dark_tokens = {
        **light,
        '--link': mix(primary, '#ffffff', 0.45),
        '--bg': dark_bg,
        '--surface': mix(dark_bg, '#ffffff', 0.05),
        '--card': mix(dark_bg, '#ffffff', 0.08),
        '--text': '#e5e7eb',
        '--muted': '#a3adbb',
        '--border': mix(dark_bg, '#ffffff', 0.16),
        '--band-bg': mix(dark_bg, '#ffffff', 0.04),
        '--band-muted': '#cbd5e1',
    }
    return {'light': light, 'dark': dark_tokens}


def css_vars(values: dict) -> str:
    return ';'.join(f'{k}:{v}' for k, v in values.items())


def css(theme: dict) -> str:
    """The page's colour rules: light by default, dark with the system setting, and the switch's choice (data-scheme
    on <html>) over both."""
    t = tokens(theme)
    light, dark = css_vars(t['light']), css_vars(t['dark'])
    return (
        f':root{{{light};color-scheme:light}}\n'
        f'@media (prefers-color-scheme: dark){{:root:not([data-scheme="light"]){{{dark};color-scheme:dark}}}}\n'
        f':root[data-scheme="dark"]{{{dark};color-scheme:dark}}'
    )
