"""
The webhook receivers: Meet Hour (/api/webhooks/meethour) and Stripe (/api/webhooks/stripe). Both check the signature
of the raw body before anything is stored or changed, so they read the body themselves instead of taking a model.
"""
from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from .. import service

router = APIRouter(prefix='/api/webhooks', tags=['webhooks'])


@router.post('/meethour')
async def meethour(request: Request):
    """Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. X-Signature is
    the HMAC-SHA256 of the raw body with MEETHOUR_WEBHOOK_SECRET; a bad or missing one answers 401."""
    raw = await request.body()
    return await run_in_threadpool(service.receive_webhook, raw, request.headers.get('x-signature'))


@router.post('/stripe')
async def stripe(request: Request):
    """Stripe (Developers › Webhooks, event checkout.session.completed): Stripe-Signature (t=..., v1=HMAC-SHA256 of
    "t.raw body" with STRIPE_WEBHOOK_SECRET) is checked before anything changes; a bad one answers 400."""
    raw = await request.body()
    return await run_in_threadpool(service.receive_stripe_webhook, raw, request.headers.get('stripe-signature'))
