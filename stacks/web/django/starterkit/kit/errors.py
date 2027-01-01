"""The kit API's errors: each becomes an HTTP status plus { error: "<code>", message: "<human text>" } (starterkit/kit/api.py)."""


class KitError(Exception):
    """A kit API answer that is not a success; some codes carry more fields (too_early: startsAt, plan_required: plan)."""

    def __init__(self, code: str, message: str, status: int = 400, extra: dict | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.extra = extra or {}


class MeetHourError(Exception):
    """
    Meet Hour refused or could not be reached. The kit API answers 502 { error: "meethour" } in live mode and 503
    { error: "demo_unavailable" } in demo mode (the pages then explain how to use your own account).
    """

    def __init__(self, message: str, status: int = 502, code=None, body=None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.body = body


class PaymentError(Exception):
    """Stripe refused or could not be reached: 502 { error: "payment_provider" }."""

    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.message = message
        self.status = status
