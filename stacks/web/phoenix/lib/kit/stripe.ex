defmodule Kit.Stripe do
  @moduledoc """
  Stripe Checkout over plain HTTPS (no Stripe SDK needed): create a Checkout Session, read one back, and check the
  Stripe-Signature of webhooks. Uses the kit owner's own Stripe account (STRIPE_SECRET_KEY; test keys work). Without
  a key the kit uses test payments instead (Kit.Service), and nothing here is called.
  API reference: https://docs.stripe.com/api/checkout/sessions
  """
  alias Kit.{Config, HTTP}

  @api "https://api.stripe.com/v1"
  # Webhook timestamps older (or newer) than this many seconds are refused.
  @tolerance 300

  defp call(method, path, form \\ nil) do
    options = [headers: [{"authorization", "Bearer " <> Config.stripe_secret()}]]
    options = if form, do: Keyword.put(options, :form, form), else: options

    case HTTP.request(method, @api <> path, options) do
      {:ok, status, %{} = data} when status in 200..299 ->
        data

      {:ok, status, data} ->
        message =
          case data do
            %{"error" => %{"message" => m}} when is_binary(m) -> m
            _ -> "Stripe answered HTTP #{status}"
          end

        raise Kit.Error.new("payment_failed", message, 502)

      {:error, _} ->
        raise Kit.Error.new("payment_unavailable", "Stripe could not be reached. Please try again.", 503)
    end
  end

  @doc "A Checkout Session for one line item (POST /v1/checkout/sessions, form-encoded): %{id, url}."
  def create_checkout(reference, metadata_key, name, unit_amount, currency, quantity, email, return_url) do
    # Only when the person gave one: Stripe refuses an empty one.
    form =
      [
        {"mode", "payment"},
        {"line_items[0][price_data][currency]", String.downcase(currency)},
        {"line_items[0][price_data][unit_amount]", Integer.to_string(unit_amount)},
        {"line_items[0][price_data][product_data][name]", String.slice(name, 0, 250)},
        {"line_items[0][quantity]", Integer.to_string(quantity)}
      ] ++
        if(email in [nil, ""], do: [], else: [{"customer_email", email}]) ++
        [
          {"client_reference_id", reference},
          {"metadata[#{metadata_key}]", reference},
          {"success_url", return_url},
          {"cancel_url", return_url}
        ]

    case call(:post, "/checkout/sessions", form) do
      %{"id" => id, "url" => url} when is_binary(id) and is_binary(url) -> %{id: id, url: url}
      _ -> raise Kit.Error.new("payment_failed", "Stripe did not return a payment page.", 502)
    end
  end

  @doc "A Checkout Session (payment_status \"paid\" once the money is taken)."
  def checkout_session(id), do: call(:get, "/checkout/sessions/" <> URI.encode(id, &URI.char_unreserved?/1))

  @doc """
  Stripe-Signature: "t=<unix>,v1=<hex>[,v1=...]". v1 = hex HMAC-SHA256 of "<t>.<raw body>" with the webhook's
  signing secret, compared in constant time; t must be within 300 seconds of now. No secret: never valid.
  """
  def verify_signature(raw_body, header, secret, now \\ nil) do
    header = header || ""

    if secret in [nil, ""] or String.trim(header) == "" do
      false
    else
      {stamp, signatures} =
        header
        |> String.split(",")
        |> Enum.reduce({nil, []}, fn part, {stamp, sigs} ->
          case String.split(String.trim(part), "=", parts: 2) do
            ["t", value] ->
              if Regex.match?(~r/^[0-9]+$/, value), do: {String.to_integer(value), sigs}, else: {stamp, sigs}

            ["v1", value] when value != "" ->
              {stamp, [String.downcase(String.trim(value)) | sigs]}

            _ ->
              {stamp, sigs}
          end
        end)

      now = now || System.system_time(:second)

      if stamp == nil or signatures == [] or abs(now - stamp) > @tolerance do
        false
      else
        expected = sign(raw_body, secret, stamp)
        # Every signature is compared (no early exit), each in constant time.
        Enum.map(signatures, &Plug.Crypto.secure_compare(expected, &1)) |> Enum.any?()
      end
    end
  end

  defp sign(raw_body, secret, stamp),
    do: :crypto.mac(:hmac, :sha256, secret, "#{stamp}." <> raw_body) |> Base.encode16(case: :lower)

  @doc "The header Stripe would send for a body (tests, and trying the receiver by hand)."
  def signature_header(raw_body, secret, stamp \\ nil) do
    t = stamp || System.system_time(:second)
    "t=#{t},v1=#{sign(raw_body, secret, t)}"
  end
end
