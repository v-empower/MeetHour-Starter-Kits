# Base of the kit API (contract/kit-api.md 1.1) and the webhook receivers: JSON in and out, never cached, errors as
# { error, message }. The web pages and the mobile app both call it; the logic is in app/services/kit_service.rb.
#
# JSON bodies are read from the raw body (request.raw_post): anything that is not a JSON object counts as {}, the way
# every kit backend reads them, and webhooks are checked against the exact bytes that were signed.
class ApiController < ActionController::API
  HOST_COOKIE = "kit_host"

  wrap_parameters false
  before_action { response.headers["Cache-Control"] = "no-store" }

  rescue_from StandardError, with: :server_error
  rescue_from MeetHourError, with: :meet_hour_error
  rescue_from KitError, with: :kit_error

  private

  def body
    @body ||= begin
      data = JSON.parse(request.raw_post.presence || "{}")
      data.is_a?(Hash) ? data : {}
    rescue JSON::ParserError
      {}
    end
  end

  # A path segment (/bookings/:id); never request.params, which would also parse the body.
  def path_id = request.path_parameters[:id].to_s

  # KIT_PUBLIC_URL, else the address the request came in on (absolute links: the theme photo, Stripe's way back).
  def origin = KitConfig.public_url.presence || request.base_url

  # The host code (X-Host-Code, mobile) or the kit_host cookie (web). A change signed by the cookie must also come from
  # the kit's own origin when the browser says where it comes from (Origin); with SameSite=Lax that is all the CSRF
  # protection a JSON API needs.
  def host?
    return true if KitService.host_allowed?(request.headers["X-Host-Code"], nil)
    return false unless KitService.host_allowed?(nil, request.cookies[HOST_COOKIE])
    request.get? || request.head? || same_origin?
  end

  def same_origin?
    sent = request.headers["Origin"]
    return true if sent.blank?
    allowed = [ request.host_with_port, request.headers["Host"] ]
    allowed << authority(KitConfig.public_url) if KitConfig.public_url.present?
    allowed.compact.map(&:downcase).include?(authority(sent).downcase)
  end

  # "host:port" of a URL, as written.
  def authority(url) = url.to_s[%r{\A[a-z][a-z0-9+.\-]*://([^/?#]*)}i, 1].to_s

  def kit_error(e)
    render json: e.as_contract, status: e.status
  end

  def meet_hour_error(e)
    if KitConfig.demo?
      render json: { "error" => "demo_unavailable", "message" => e.message, "code" => e.reason }, status: 503
    elsif e.plan_missing?
      # Live mode on a plan without the feature: say which Meet Hour plan the use case needs (contract › Plans).
      plan = (KitConfig.use_case["plan"].presence || "developer").to_s
      render json: { "error" => "plan_required", "plan" => plan, "message" => "This needs the Meet Hour #{plan.capitalize} plan." }, status: 402
    else
      # One log line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
      logger.warn("Meet Hour: #{e.message} (status #{e.status}, code #{e.reason.inspect})")
      render json: { "error" => "meethour", "message" => e.message, "code" => e.reason }, status: 502
    end
  end

  def server_error(e)
    report = "Kit error: #{e.class}: #{e.message}\n#{Array(e.backtrace).first(10).join("\n")}"
    Rails.env.test? ? warn(report) : logger.error(report)
    render json: { "error" => "server", "message" => "Something went wrong. Please try again." }, status: 500
  end
end
