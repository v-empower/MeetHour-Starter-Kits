# Stripe Checkout over plain HTTPS (no Stripe SDK needed): create a Checkout Session, read one back, and check the
# Stripe-Signature of webhooks. Uses the kit owner's own Stripe account (STRIPE_SECRET_KEY; test keys work). Without a
# key the kit uses test payments instead (KitService), and nothing here is called.
# API reference: https://docs.stripe.com/api/checkout/sessions
module StripeCheckout
  API = "https://api.stripe.com/v1"
  USER_AGENT = "meethour-starter-kit-rails/1.1"
  # Webhook timestamps older (or newer) than this many seconds are refused.
  TOLERANCE = 300

  module_function

  # A Checkout Session for one line item (POST /v1/checkout/sessions, form-encoded): { id, url }.
  def create_checkout(reference:, metadata_key:, name:, unit_amount:, currency:, quantity:, email:, return_url:)
    form = [
      [ "mode", "payment" ],
      [ "line_items[0][price_data][currency]", currency.downcase ],
      [ "line_items[0][price_data][unit_amount]", unit_amount.to_s ],
      [ "line_items[0][price_data][product_data][name]", name[0, 250] ],
      [ "line_items[0][quantity]", quantity.to_s ]
    ]
    form << [ "customer_email", email ] if email.present? # only when the person gave one: Stripe refuses an empty one
    form.push([ "client_reference_id", reference ], [ "metadata[#{metadata_key}]", reference ],
              [ "success_url", return_url ], [ "cancel_url", return_url ])
    data = call(:post, "/checkout/sessions", form)
    raise KitError.new("payment_failed", "Stripe did not return a payment page.", 502) unless data["id"].is_a?(String) && data["url"].is_a?(String)
    { id: data["id"], url: data["url"] }
  end

  # A Checkout Session (payment_status "paid" once the money is taken).
  def checkout_session(session_id)
    call(:get, "/checkout/sessions/#{ERB::Util.url_encode(session_id)}")
  end

  # Stripe-Signature: "t=<unix>,v1=<hex>[,v1=...]". v1 = hex HMAC-SHA256 of "<t>.<raw body>" with the webhook's
  # signing secret, compared in constant time; t must be within TOLERANCE seconds of now. No secret: never valid.
  def verify_signature(raw_body, header, secret, now = Time.now.to_i)
    return false if secret.blank? || header.blank? || !header.ascii_only?
    stamp = nil
    signatures = []
    header.split(",").each do |part|
      key, _, value = part.strip.partition("=")
      if key == "t" && value.match?(/\A\d+\z/) then stamp = value.to_i
      elsif key == "v1" && value.present? then signatures << value.strip.downcase
      end
    end
    return false if stamp.nil? || signatures.empty? || (now - stamp).abs > TOLERANCE
    expected = OpenSSL::HMAC.hexdigest("SHA256", secret, "#{stamp}.#{raw_body}")
    signatures.map { |s| ActiveSupport::SecurityUtils.secure_compare(expected, s) }.any?
  end

  # The header Stripe would send for a body (tests, and trying the receiver by hand).
  def signature_header(raw_body, secret, stamp = Time.now.to_i)
    "t=#{stamp},v1=#{OpenSSL::HMAC.hexdigest('SHA256', secret, "#{stamp}.#{raw_body}")}"
  end

  def call(method, path, form = nil)
    headers = { "Authorization" => "Bearer #{KitConfig.stripe_secret}", "Accept" => "application/json", "User-Agent" => USER_AGENT }
    res = method == :post ? KitHttp.post_form("#{API}#{path}", form, headers) : KitHttp.request(:get, "#{API}#{path}", headers)
    data = KitHttp.json(res)
    unless res.status.between?(200, 299) && data.is_a?(Hash)
      error = data.is_a?(Hash) && data["error"].is_a?(Hash) ? data["error"] : {}
      raise KitError.new("payment_failed", error["message"].is_a?(String) ? error["message"] : "Stripe answered HTTP #{res.status}", 502)
    end
    data
  rescue KitHttp::Unreachable
    raise KitError.new("payment_unavailable", "Stripe could not be reached. Please try again.", 503)
  end
end
