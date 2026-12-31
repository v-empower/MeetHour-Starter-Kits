"""The kit API's errors: each becomes an HTTP status plus { error: "<code>", message: "<human text>" } (starterkit/api.py)."""


class KitError(Exception):
    """A kit API answer that is not a success; some codes carry more fields (too_early: startsAt)."""

    def __init__(self, code: str, message: str, status: int = 400, extra: dict | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.extra = extra or {}


class MeetHourError(Exception):
    """
    Meet Hour refused or could not be reached. The kit API answers 502 { error: "meethour" } in live mode (402
    { error: "plan_required", plan } when the account's plan lacks the feature, Meet Hour code 1181) and 503
    { error: "demo_unavailable" } in demo mode (the pages then explain how to use your own account).
    """

    # Meet Hour's code for "your plan does not include this feature" (answered with HTTP 403).
    PLAN_FEATURE_MISSING = 1181

    def __init__(self, message: str, status: int = 502, reason=None, body=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.reason = reason
        self.body = body

    def plan_missing(self) -> bool:
        try:
            return int(str(self.reason)) == self.PLAN_FEATURE_MISSING
        except (TypeError, ValueError):
            return False
