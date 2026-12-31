# Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME / KIT_USE_CASE),
# read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts), and the kit's
# environment (contract/kit-api.md › Environment), read from the process environment when it is used. Empty values fall
# back to the defaults here.
module KitConfig
  HEX6 = /\A#[0-9a-f]{6}\z/i
  CURRENCY = /\A[A-Z]{3}\z/
  VAR = /\{(\w+)\}/
  ACCOUNT_KEYS = %w[MEETHOUR_CLIENT_ID MEETHOUR_CLIENT_SECRET MEETHOUR_USERNAME MEETHOUR_PASSWORD].freeze

  @cache = {}

  class << self
    # kit/catalog.json and kit.config.json are written into the stack by the kit generator (scripts/create-kit.mjs).
    attr_writer :catalog_path, :config_path

    def catalog_path = @catalog_path || Rails.root.join("kit", "catalog.json")
    def config_path = @config_path || Rails.root.join("kit.config.json")

    def catalog
      read_json(catalog_path, required: true)
    end

    # kit.config.json: theme, useCase, appName, brand (my-brand kits), conference (Studio choices), products.
    def kit_config
      data = read_json(config_path, required: false)
      data.is_a?(Hash) ? data : {}
    end

    def env(name)
      ENV.fetch(name, "").strip
    end

    # ---- Theme and use case --------------------------------------------------------------------------------------

    # The theme: the customer's own brand ("my-brand" kits) or one of the 22 dashboard themes.
    def theme
      key = env("KIT_THEME").presence || kit_config["theme"].presence || "clinic"
      return brand_theme(find_theme("corporate") || catalog["themes"].first) if key == "my-brand"
      find_theme(key) || find_theme("clinic")
    end

    def find_theme(key)
      catalog["themes"].find { |t| t["key"] == key }
    end

    # A colour 55% of the way to black (the brand's dark shade for footers and bands).
    def mix_dark(hex)
      n = hex[1, 6].to_i(16)
      "#" + [ (n >> 16) & 255, (n >> 8) & 255, n & 255 ].map { |v| format("%02x", (v * 0.45 + 0.5).floor) }.join
    end

    def use_case
      cases = catalog["useCases"]
      key = env("KIT_USE_CASE").presence || kit_config["useCase"].presence || theme["defaultUseCase"].presence || "telehealth"
      cases[key] || cases["telehealth"]
    end

    def app_name
      config = kit_config
      mine = (env("KIT_THEME").presence || config["theme"]) == "my-brand"
      brand_name = mine ? (env("KIT_BRAND_NAME").presence || obj(config["brand"])["name"]) : nil
      (env("KIT_APP_NAME").presence || config["appName"].presence || brand_name.presence || theme["name"]).to_s
    end

    # The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}.
    def text_vars
      u = use_case
      { "noun" => u["session"]["noun"], "nounPlural" => u["session"]["nounPlural"],
        "host" => u["hostLabel"].downcase, "guest" => u["guestLabel"].downcase }
    end

    # Fill {noun}, {host}, {guest} ... in a text and start it with a capital letter.
    def fill(text, extra = {})
      values = text_vars.merge(extra)
      out = text.to_s.gsub(VAR) { values.key?($1) ? values[$1].to_s : $& }
      out[0].to_s.upcase + out[1..].to_s
    end

    # Which session kind the use case's flow books.
    def session_kind
      { "one_to_one" => "slot", "queue" => "queue", "group" => "group", "webinar" => "webinar" }.fetch(use_case["flow"], "slot")
    end

    # ---- Environment ---------------------------------------------------------------------------------------------

    # live when the four Meet Hour account values are set, else demo.
    def mode
      ACCOUNT_KEYS.all? { |k| env(k).present? } ? "live" : "demo"
    end

    def demo? = mode == "demo"
    def client_id = env("MEETHOUR_CLIENT_ID")
    def client_secret = env("MEETHOUR_CLIENT_SECRET")
    def username = env("MEETHOUR_USERNAME")
    def password = env("MEETHOUR_PASSWORD")
    def api_key = env("MEETHOUR_API_KEY")
    def webhook_secret = env("MEETHOUR_WEBHOOK_SECRET").presence || (demo? ? "demo-secret" : "")
    def api_base = (env("MEETHOUR_API_BASE").presence || "https://api.meethour.io").chomp("/")
    def domain = env("MEETHOUR_CONFERENCE_DOMAIN").presence || "meethour.io"
    def sdk_release = env("MEETHOUR_SDK_RELEASE").presence || "v2.4.6"
    def demo_url = env("MEETHOUR_DEMO_TOKEN_URL").presence || "https://api.meethour.io/api/v1.2/starter-kits/demo/token"

    # The host code (HOST_ACCESS_CODE); "demo" in demo mode when empty; required in live mode.
    def host_code
      env("HOST_ACCESS_CODE").presence || (demo? ? "demo" : "")
    end

    def timezone
      zone = env("KIT_TIMEZONE").presence || "UTC"
      TZInfo::Timezone.get(zone)
      zone
    rescue TZInfo::InvalidTimezoneIdentifier
      "UTC"
    end

    def join_early_minutes
      Float(env("KIT_JOIN_EARLY_MINUTES").presence || 10).to_i
    rescue ArgumentError
      10
    end

    # KIT_PUBLIC_URL without the trailing slash, or "" when not set.
    def public_url = env("KIT_PUBLIC_URL").sub(%r{/+\z}, "")

    # ---- Payments (contract › Use case features › Payments) ----------------------------------------------------

    def stripe_secret = env("STRIPE_SECRET_KEY")
    def stripe_webhook_secret = env("STRIPE_WEBHOOK_SECRET")

    # stripe with STRIPE_SECRET_KEY, else test (the Pay button marks it paid, nothing is charged).
    def payment_provider = stripe_secret.present? ? "stripe" : "test"

    # The use case's payment with the .env overrides ({ mode, price, currency, label }), or nil when it takes none.
    def payment
      p = use_case["payment"]
      return nil unless p.is_a?(Hash) && %w[booking products].include?(p["mode"])
      if p["mode"] == "products"
        first = products.first || {}
        return { "mode" => "products", "price" => nil, "currency" => first["currency"], "label" => nil }
      end
      price = env("KIT_PRICE")
      currency = env("KIT_CURRENCY").upcase
      {
        "mode" => "booking",
        "price" => price.match?(/\A\d+\z/) && price.to_i.positive? ? price.to_i : [ 0, p["price"].to_i ].max,
        "currency" => CURRENCY.match?(currency) ? currency : (p["currency"].presence || "USD").to_s.upcase,
        "label" => (p["label"].presence || "Booking").to_s
      }
    end

    # GET /api/kit/config › payments: { provider, mode, price, currency, label }, or nil.
    def payments
      p = payment
      p && { "provider" => payment_provider }.merge(p)
    end

    # Paid bookings: a new booking is unpaid until the guest pays.
    def paid_bookings?
      p = payment
      p.present? && p["mode"] == "booking" && p["price"].positive?
    end

    # The products for sale (payment.mode "products"): kit.config.json "products" replaces the use case's list.
    def products
      u = use_case
      return [] unless obj(u["payment"])["mode"] == "products"
      own = kit_config["products"]
      rows = own.is_a?(Array) ? own : (u["products"] || [])
      rows.filter_map { |p| product(p) }
    end

    private

    def product(p)
      return nil unless p.is_a?(Hash)
      id = p["id"].is_a?(String) || p["id"].is_a?(Integer) ? p["id"].to_s.strip : ""
      price = Float(p["price"]).to_i rescue 0
      return nil if id.empty? || price <= 0
      currency = p["currency"].is_a?(String) ? p["currency"].upcase : ""
      image = (p["imageUrl"].presence || p["image"].presence || "").to_s
      {
        "id" => id[0, 64], "name" => (p["name"].presence || id).to_s[0, 120],
        "description" => p["description"].to_s[0, 300], "price" => price,
        "currency" => CURRENCY.match?(currency) ? currency : "USD",
        "imageUrl" => image.start_with?("https://", "/") ? image : ""
      }
    end

    # "My brand": .env (KIT_BRAND_NAME, KIT_BRAND_PRIMARY, KIT_BRAND_ACCENT, KIT_BRAND_LOGO_URL, written by the Studio
    # download) over kit.config.json "brand" over the corporate theme (texts, photo, icons). A KIT_BRAND_PRIMARY sets
    # all the colours: primary_hover is the same colour and dark is it 55% of the way to black.
    def brand_theme(base)
      brand = obj(kit_config["brand"])
      brand_colors = obj(brand["colors"])
      env_primary = hex(env("KIT_BRAND_PRIMARY"))
      primary = env_primary || brand_colors["primary"] || base["colors"]["primary"]
      accent = hex(env("KIT_BRAND_ACCENT")) || brand_colors["accent"] || base["colors"]["accent"]
      colors = if env_primary
        { "primary" => primary, "primary_hover" => primary, "dark" => mix_dark(primary), "accent" => accent, "on_primary" => "#ffffff" }
      else
        base["colors"].merge(brand_colors).merge("accent" => accent)
      end
      env_logo = env("KIT_BRAND_LOGO_URL")
      base.merge(brand).merge(
        "key" => "my-brand",
        "name" => env("KIT_BRAND_NAME").presence || brand["name"].presence || base["name"],
        "colors" => colors,
        "logo" => env_logo.start_with?("https://") ? env_logo : brand["logo"],
        "texts" => base["texts"].merge(obj(brand["texts"]).reject { |_, v| v.nil? || v == "" || (v.respond_to?(:empty?) && v.empty?) })
      )
    end

    def hex(value)
      v = value.to_s.strip
      HEX6.match?(v) ? v.downcase : nil
    end

    def obj(value)
      value.is_a?(Hash) ? value : {}
    end

    # A JSON file, read again only when it changed.
    def read_json(path, required:)
      stat = File.stat(path)
      stamp = [ stat.mtime.to_r, stat.size ]
      hit = @cache[path.to_s]
      return hit[1] if hit && hit[0] == stamp
      data = JSON.parse(File.read(path, encoding: "UTF-8"))
      @cache[path.to_s] = [ stamp, data ]
      data
    rescue Errno::ENOENT
      raise "The theme catalog is missing (#{path}). Kits come with it; in the starter kits repository run: " \
            "node scripts/create-kit.mjs --in-place --stack rails" if required
      {}
    end
  end
end
