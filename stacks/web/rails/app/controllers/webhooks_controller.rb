# Webhook receivers. The signature is checked against the raw body before anything is stored or changed.
class WebhooksController < ApiController
  # Meet Hour (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. X-Signature is the hex
  # HMAC-SHA256 of the raw body with MEETHOUR_WEBHOOK_SECRET (demo: demo-secret).
  def meethour
    render json: KitService.receive_webhook(request.raw_post, request.headers["X-Signature"])
  end

  # Stripe (Developers › Webhooks, event checkout.session.completed): Stripe-Signature (t=..., v1=HMAC-SHA256 of
  # "t.raw body" with STRIPE_WEBHOOK_SECRET) is checked before anything changes; a bad one answers 400.
  def stripe
    render json: KitService.receive_stripe_webhook(request.raw_post, request.headers["Stripe-Signature"])
  end
end
