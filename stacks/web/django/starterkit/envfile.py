"""
The kit folder's .env (next to docker-compose.yml), read the way docker compose reads it, so the same file works with
and without Docker: KEY=value lines, values unquoted or in quotes, "#" starts a comment only at the start of a line or
after a space (KIT_BRAND_PRIMARY=#0ea5e9 is a colour), spaces need no quotes (KIT_BRAND_NAME=Bright Dental).
Values already set (the environment, docker compose) win.
"""
import os
import re
from pathlib import Path

_KEY = re.compile(r'^[A-Za-z_][A-Za-z0-9_.]*$')


def parse(contents: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in re.split(r'\r\n|\n|\r', contents):
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith('export '):
            line = line[7:].lstrip()
        key, eq, raw = line.partition('=')
        key = key.strip()
        if not eq or not _KEY.match(key):
            continue
        out[key] = _value(raw.lstrip())
    return out


def _value(raw: str) -> str:
    quote = raw[:1]
    if quote in ('"', "'"):
        end = raw.find(quote, 1)
        if end != -1:
            inner = raw[1:end]
            if quote == '"':
                inner = inner.replace('\\\\', '\0').replace('\\n', '\n').replace('\\"', '"').replace('\0', '\\')
            return inner
    return re.sub(r'\s+#.*$', '', raw).rstrip()


def load(path: Path) -> None:
    """Add the file's values that are not set yet."""
    if not path.is_file():
        return
    try:
        contents = path.read_text(encoding='utf-8')
    except OSError:
        return
    for key, value in parse(contents).items():
        os.environ.setdefault(key, value)
