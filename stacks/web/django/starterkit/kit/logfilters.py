"""Logging: the kit API's 502 / 503 answers are Meet Hour's or Stripe's (logged once as a warning), not server faults."""
import logging


class SkipUpstreamAnswers(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        request = getattr(record, 'request', None)
        path = getattr(request, 'path', '') or ''
        return not (getattr(record, 'status_code', None) in (502, 503) and path.startswith('/api/'))
