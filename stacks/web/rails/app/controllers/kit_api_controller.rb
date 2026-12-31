# The kit API's public endpoints (contract › Public endpoints): health, config, slots, sessions, bookings, the waiting
# room and joining, payments, products and orders. Guests are known by their booking token (X-Booking-Token), buyers
# by their order token (X-Order-Token).
class KitApiController < ApiController
  def health
    render json: { "ok" => true, "mode" => KitConfig.mode, "theme" => KitConfig.theme["key"],
                   "useCase" => KitConfig.use_case["key"], "version" => KitConfig.catalog["version"] }
  end

  def kit_config
    theme = KitConfig.theme
    photo = theme["photo"].to_s
    photo_url = photo.start_with?("http://", "https://") ? photo : "#{origin}/#{photo.delete_prefix('/')}"
    render json: {
      "mode" => KitConfig.mode,
      "appName" => KitConfig.app_name,
      "theme" => theme.merge("photoUrl" => photo_url),
      "useCase" => KitConfig.use_case,
      # my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
      "brand" => theme["key"] == "my-brand" ? { "name" => theme["name"], "logo" => theme["logo"], "colors" => theme["colors"] } : nil,
      "conference" => { "domain" => KitConfig.domain },
      "hostCodeHint" => KitConfig.demo? ? KitConfig.host_code : nil,
      "timezone" => KitConfig.timezone,
      # { provider: stripe|test, mode: booking|products, price, currency, label }, or null (no payments).
      "payments" => KitConfig.payments
    }
  end

  def slots
    render json: KitService.slots(request.query_parameters["date"].to_s)
  end

  def sessions
    render json: KitService.sessions
  end

  def create_booking
    render json: KitService.create_booking(body), status: :created
  end

  def booking
    render json: KitService.get_booking(path_id, booking_token)
  end

  def checkin
    render json: KitService.checkin(path_id, booking_token)
  end

  def join
    render json: KitService.join(path_id, booking_token)
  end

  def pay
    render json: KitService.pay(path_id, booking_token, body["returnUrl"], origin)
  end

  def products
    render json: KitService.products(origin)
  end

  def create_order
    render json: KitService.create_order(body, origin), status: :created
  end

  def order
    render json: KitService.get_order(path_id, request.headers["X-Order-Token"].presence)
  end

  # Anything else under /api. Unknown host routes need the host sign-in first, like the known ones.
  def not_found
    if request.path.start_with?("/api/kit/host/") && !host?
      raise KitError.new("host_auth", "Sign in with the host code.", 401)
    end
    raise KitError.new("not_found", "No such kit API route.", 404)
  end

  private

  def booking_token
    request.headers["X-Booking-Token"].presence || request.query_parameters["token"].presence
  end
end
