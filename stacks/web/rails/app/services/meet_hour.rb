# Meet Hour API v1.2 client for the kit backend: access token, schedule meeting, join token (getjwt), webinars,
# contacts, recordings, the demo token, and the webhook signature. Plain HTTPS with Net::HTTP (KitHttp).
# API reference: https://portal.meethour.io/docs/api
# SDK catalogue: https://github.com/v-empower/MeetHour-Web-MobileSDKs
module MeetHour
  USER_AGENT = "meethour-starter-kit-rails/1.1"

  # Schedule Meeting options the demo meetings accept.
  DEMO_OPTIONS = %w[ALLOW_GUEST ENABLE_LOBBY WHITE_BOARD LIVEPAD ENABLE_BREAKOUT_ROOMS DISABLE_SCREEN_SHARING_FOR_GUEST MUTE_PARTICIPANTS].freeze

  @token = { key: nil, value: "", expires: Time.at(0) }
  @token_lock = Mutex.new

  class << self
    # Ask for a new access token next time (tests).
    def forget_token
      @token_lock.synchronize { @token = { key: nil, value: "", expires: Time.at(0) } }
    end

    # POST to the Meet Hour API with the account's access token; Meet Hour's own errors become MeetHourError.
    def post(path, body, auth: true)
      headers = { "Accept" => "application/json", "User-Agent" => USER_AGENT }
      headers["Authorization"] = "Bearer #{access_token}" if auth
      status, data = send_json("#{KitConfig.api_base}/#{path.delete_prefix('/')}", body, headers)
      raise MeetHourError.new("Meet Hour answered HTTP #{status} without JSON", 502) unless data.is_a?(Hash)
      if status < 200 || status >= 300 || data["success"] == false
        message = data["message"].is_a?(String) && data["message"].present? ? data["message"] : "Meet Hour answered HTTP #{status}"
        raise MeetHourError.new(message, status >= 400 ? status : 502, data["code"], data)
      end
      data
    end

    # OAuth password grant with the account in .env; kept until a minute before it expires.
    def access_token
      key = [ KitConfig.api_base, KitConfig.client_id, KitConfig.username ]
      @token_lock.synchronize do
        return @token[:value] if @token[:key] == key && @token[:expires] > Time.now
      end
      data = post("oauth/token", {
        "grant_type" => "password", "client_id" => KitConfig.client_id, "client_secret" => KitConfig.client_secret,
        "username" => KitConfig.username, "password" => KitConfig.password, "scope" => ""
      }, auth: false)
      value = data["access_token"]
      raise MeetHourError.new("No access token in the Meet Hour answer", 502) unless value.is_a?(String) && value.present?
      ttl = begin
        Integer(data["expires_in"] || 3600)
      rescue ArgumentError, TypeError, FloatDomainError
        3600
      end
      @token_lock.synchronize { @token = { key: key, value: value, expires: Time.now + [ 1, ttl - 60 ].max } }
      value
    end

    # Date parts Meet Hour's schedule API takes, in the kit's time zone.
    def schedule_parts(starts_at, zone)
      t = KitTime.local(starts_at, zone)
      {
        "meeting_date" => format("%02d-%02d-%04d", t.day, t.month, t.year),
        "meeting_time" => format("%02d:%02d", (t.hour % 12).nonzero? || 12, t.min),
        "meeting_meridiem" => t.hour < 12 ? "AM" : "PM"
      }
    end

    # Schedule a meeting on the account, with no attendees (nobody is added to the account's contacts). ghost_owner
    # (silent observer use cases): a token issued for the owner's own e-mail joins in Ghost mode (not shown to others).
    def schedule_meeting(title, starts_at, duration_min, passcode, options, ghost_owner: false)
      zone = KitConfig.timezone
      body = { "meeting_name" => title, "agenda" => title, "passcode" => passcode }
        .merge(schedule_parts(starts_at, zone))
        .merge("timezone" => zone, "duration_hr" => duration_min / 60, "duration_min" => duration_min % 60,
               "options" => options.presence || [ "ALLOW_GUEST" ], "is_show_portal" => 0, "send_calendar_invite" => 0)
      body["ghost_owner"] = 1 if ghost_owner
      data = post("api/v1.2/meeting/schedulemeeting", body)
      meeting = data["data"].is_a?(Hash) ? data["data"] : {}
      { meeting_id: meeting["meeting_id"].to_s, passcode: (meeting["passcode"].presence || passcode).to_s }
    end

    # Generate JWT for an app user (no Meet Hour contact needed): the kit's own person id, name and e-mail, and the
    # role the kit server decides (moderator for the host, participant for everyone else). The token is requested with
    # the meeting owner's access token, which is what lets Meet Hour make an app user a moderator. Also sends the
    # kit's Conference UI Settings (ui_config) and, when the kit uses its own, Config Settings (config).
    def join_token(meeting_id, user_id, name, email, host, ui = nil, config = nil)
      body = {
        "meeting_id" => meeting_id, "app_user_id" => user_id, "app_user_name" => name, "app_user_email" => email.to_s,
        "is_host" => host ? 1 : 0, "role" => host ? "moderator" : "participant"
      }
      body["ui_config"] = ui if ui.present?
      body["config"] = config if config.present?
      post("api/v1.2/getjwt", body)["jwt"].to_s
    end

    # The silent observer's token (Generate JWT): app user "observer" with the meeting owner's own e-mail
    # (MEETHOUR_USERNAME) as moderator. On a meeting scheduled with ghost_owner, Meet Hour marks this token GHOST_MODE
    # (the observer is not shown); ui_config carries the read-only ghost toolbar.
    def observer_token(meeting_id, name, ui, config = nil)
      body = {
        "meeting_id" => meeting_id, "app_user_id" => "observer", "app_user_name" => name,
        "app_user_email" => KitConfig.username, "is_host" => 1, "role" => "moderator", "ui_config" => ui
      }
      body["config"] = config if config.present?
      post("api/v1.2/getjwt", body)["jwt"].to_s
    end

    def schedule_webinar(title, starts_at, duration_min)
      zone = KitConfig.timezone
      stamp = ->(t) { KitTime.local(t, zone).strftime("%Y-%m-%d %H:%M") }
      data = post("api/v1.2/webinar/schedule", {
        "title" => title, "topic" => title, "startAt" => stamp.(starts_at),
        "endAt" => stamp.(starts_at + duration_min.minutes), "timezone" => zone
      })
      meeting = data["meeting"].is_a?(Hash) ? data["meeting"] : {}
      { meeting_id: (data["room"].presence || meeting["meeting_id"].presence || "").to_s, passcode: "" }
    end

    def add_registrant(meeting_id, name, email)
      first, _, last = name.partition(" ")
      post("api/v1.2/webinar/registrants/create", { "meeting_id" => meeting_id, "first_name" => first, "last_name" => last, "email" => email })
    end

    def webinar_token(meeting_id, host, name, email, user_id)
      body = { "room" => meeting_id, "role" => host ? "moderator" : "visitor", "name" => name }
      body["email"] = email unless email.nil?
      body["user_id"] = user_id
      post("api/v1.2/webinar/token", body)["jwt"].to_s
    end

    def contacts
      data = post("api/v1.2/customer/contacts", { "limit" => 50, "page" => 1 })
      Array(data["contacts"]).select { |c| c.is_a?(Hash) }.map do |c|
        { "id" => (c["id"].presence || "").to_s,
          "name" => [ c["first_name"], c["last_name"] ].map(&:to_s).reject(&:empty?).join(" "),
          "email" => c["email"].to_s }
      end
    end

    def recordings
      data = post("api/v1.2/customer/videorecordinglist", { "limit" => 20, "page" => 1 })
      data.select { |key, found| key.end_with?("recordings") && found.is_a?(Array) }.values.flatten(1).select { |r| r.is_a?(Hash) }.map do |r|
        { "name" => (r["recording_name"].presence || r["name"].presence || "Recording").to_s,
          "date" => r["recording_date"].to_s, "duration" => r["duration"].to_s, "meetingId" => r["meeting_id"].to_s }
      end
    end

    # Demo mode: a token for a short test meeting from the Meet Hour portal (no keys needed).
    def demo_token(role, name, meeting_id: nil, lobby: false, options: [], ui: nil, config: nil)
      body = { "role" => role, "name" => name }
      body["meeting_id"] = meeting_id unless meeting_id.nil?
      body["lobby"] = lobby
      body["ui_config"] = ui unless ui.nil?
      body["config"] = config unless config.nil?
      body["options"] = Array(options) & DEMO_OPTIONS
      status, data = send_json(KitConfig.demo_url, body, { "Accept" => "application/json", "User-Agent" => USER_AGENT })
      unless status.between?(200, 299) && data.is_a?(Hash) && data["success"]
        has_reason = data.is_a?(Hash) && data.key?("reason")
        reason = has_reason ? data["reason"] : (status == 404 && data.nil? ? "unavailable" : "failed")
        # The portal's own reason text when it gives one (demo off, meeting ended); otherwise a plain sentence.
        message = has_reason && data["message"].is_a?(String) && data["message"].present? ? data["message"] : "Demo meetings are not available right now."
        raise MeetHourError.new(message, status == 404 && reason == "unknown_meeting" ? 404 : 503, reason, data)
      end
      {
        meeting_id: data["meeting_id"].to_s, passcode: data["passcode"].to_s, jwt: data["jwt"].to_s,
        domain: data["domain"].to_s, api_key: data["api_key"]&.to_s, expires_at: data["expires_at"].to_s
      }
    end

    # Webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret.
    def sign(raw_body, secret)
      OpenSSL::HMAC.hexdigest("SHA256", secret, raw_body)
    end

    # Compared in constant time; no secret or no signature never matches.
    def verify_signature(raw_body, signature, secret)
      return false if signature.blank? || secret.blank? || !signature.ascii_only?
      ActiveSupport::SecurityUtils.secure_compare(sign(raw_body, secret), signature.strip.downcase)
    end

    # This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token.
    def join_url(domain, meeting_id, passcode, jwt)
      query = passcode.present? ? { "pcode" => passcode, "mt" => jwt } : { "mt" => jwt }
      "https://#{domain}/#{ERB::Util.url_encode(meeting_id)}?#{URI.encode_www_form(query)}"
    end

    private

    def send_json(url, body, headers)
      res = KitHttp.post_json(url, body, headers)
      [ res.status, KitHttp.json(res) ]
    rescue KitHttp::Unreachable
      raise MeetHourError.new("Meet Hour could not be reached. Check the internet connection and MEETHOUR_API_BASE.", 503, "unreachable")
    end
  end
end
