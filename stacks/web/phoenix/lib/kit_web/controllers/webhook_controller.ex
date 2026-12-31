defmodule KitWeb.WebhookController do
  @moduledoc "The webhook receivers. Signatures are checked on the raw body before anything is stored or changed."
  use KitWeb.Api

  alias Kit.Service

  @doc """
  Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. X-Signature is the
  HMAC-SHA256 of the raw body with MEETHOUR_WEBHOOK_SECRET.
  """
  def meethour(conn, _), do: json(conn, Service.receive_webhook(conn.assigns.raw_body, header(conn, "x-signature")))

  @doc """
  Stripe (Developers › Webhooks, event checkout.session.completed): Stripe-Signature (t=..., v1=HMAC-SHA256 of
  "t.raw body" with STRIPE_WEBHOOK_SECRET); a bad one answers 400.
  """
  def stripe(conn, _),
    do: json(conn, Service.receive_stripe_webhook(conn.assigns.raw_body, header(conn, "stripe-signature")))
end
