# The kit API's host endpoints (contract › Host endpoints, Meeting look and behaviour). The host signs in with the host
# code: POST /api/kit/host/login sets the kit_host cookie (web), or every request sends X-Host-Code (mobile).
class HostApiController < ApiController
  COOKIE_TTL = 12.hours

  before_action :require_host, except: %i[login logout]

  # Host sign-in tries: 30 a minute per address (per server process), like the other kit stacks.
  rate_limit to: 30, within: 1.minute, only: :login, store: Rails.cache,
             with: -> { raise KitError.new("too_many", "Too many tries. Please wait a minute and try again.", 429) }

  def login
    code = KitService.text_of(body["code"])
    raise KitError.new("host_auth", "That host code is not right.", 401) unless KitService.host_allowed?(code, nil)
    # httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on HTTPS
    # (also behind a proxy when KIT_PUBLIC_URL is https). Set on the response itself: Rails' cookie jar would leave
    # out a Secure cookie on a request that reached the kit as plain HTTP from a TLS proxy.
    response.set_cookie(HOST_COOKIE, {
      value: KitService.host_cookie_value, max_age: COOKIE_TTL.to_i, expires: COOKIE_TTL.from_now, path: "/",
      httponly: true, same_site: :lax, secure: request.ssl? || KitConfig.public_url.start_with?("https://")
    })
    render json: { "ok" => true }
  end

  def logout
    response.delete_cookie(HOST_COOKIE, path: "/", same_site: :lax)
    render json: { "ok" => true }
  end

  def overview
    render json: KitService.overview
  end

  def create_session
    render json: KitService.create_session(body), status: :created
  end

  def admit
    render json: KitService.admit(path_id)
  end

  def join
    render json: KitService.host_join(path_id, body["name"])
  end

  def observe
    render json: KitService.host_observe(path_id, body["name"])
  end

  def contacts
    render json: KitService.host_contacts
  end

  def recordings
    render json: KitService.host_recordings
  end

  # The signed test event goes to this server's own listening address (PORT, else the port the request came in on),
  # never the Host the browser sent: a proxy or Docker's port mapping would point elsewhere.
  def webhook_test
    port = ENV["PORT"].presence || request.server_port
    render json: KitService.webhook_test("http://127.0.0.1:#{port}/api/webhooks/meethour")
  end

  def conference
    c = KitConfig.catalog["conference"]
    render json: { "settings" => Conference.settings, "toolbar" => c["toolbar"], "configOptions" => c["configOptions"], "mode" => KitConfig.mode }
  end

  def save_conference
    render json: { "settings" => Conference.save_host_choice(body) }
  end

  def reset_conference
    render json: { "settings" => Conference.reset_host_choice }
  end

  private

  def require_host
    raise KitError.new("host_auth", "Sign in with the host code.", 401) unless host?
  end
end
