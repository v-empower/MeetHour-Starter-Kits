# The kit API's logic (contract/kit-api.md 1.1): slots, sessions, bookings, waiting room, joining, payments (paid
# bookings, products and orders), the silent observer, the host dashboard and webhooks. The controllers in
# app/controllers call these methods; nothing here knows about HTTP requests.
module KitService
  SAMPLE_NAMES = [ "Jordan Reyes", "Priya Nair", "Sam Okafor", "Lena Fischer", "Mateo García", "Aiko Tanaka" ].freeze
  EMAIL = /\A[^\s@]+@[^\s@]+\.[^\s@]+\z/

  module_function

  # ---- Helpers ---------------------------------------------------------------------------------------------------

  def sha256(value) = Digest::SHA256.hexdigest(value)

  def same?(a, b) = ActiveSupport::SecurityUtils.secure_compare(a.to_s, b.to_s)

  # A private token (32 random bytes, url-safe); only its hash is stored.
  def new_token = SecureRandom.urlsafe_base64(32)

  # A request value as text (numbers too); anything else is empty.
  def text_of(value)
    case value
    when String then value
    when Numeric then value.to_s
    else ""
    end
  end

  def num(value)
    return 0.0 if value == true || value == false
    n = Float(value)
    n.finite? ? n : 0.0
  rescue ArgumentError, TypeError
    0.0
  end

  def sample_email(name) = "#{name.split(' ').first.downcase}@example.com"

  def use_case = KitConfig.use_case

  def live? = KitConfig.mode == "live"

  # ---- Sample data -----------------------------------------------------------------------------------------------

  # Sample data for demo mode, relative to now (once per database).
  def ensure_seeded
    return if Setting.get("seeded")
    ApplicationRecord.transaction do
      seed unless Setting.get("seeded")
    end
  end

  def seed
    u = use_case
    kind = KitConfig.session_kind
    now = KitTime.now
    # The next 5 minutes, then the given minutes later.
    start = ->(minutes) { Time.at(((now.to_r + minutes * 60) / 300).ceil * 300).utc }
    make = ->(title, minutes) do
      KitSession.create!(title: title, kind: kind, starts_at: start.(minutes), duration_min: u["session"]["durationMin"],
                         capacity: u["session"]["capacity"], status: "scheduled")
    end
    # Sample bookings of paid use cases are paid already.
    p = KitConfig.paid_bookings? ? KitConfig.payment : nil
    book = ->(session, name, status) do
      session.bookings.create!(name: name, email: sample_email(name), status: status, token_hash: sha256(new_token),
                               payment_status: p ? "paid" : "none", amount: p&.dig("price"), currency: p&.dig("currency"),
                               paid_at: p ? now : nil)
    end

    if KitConfig.demo?
      if %w[group webinar].include?(kind)
        title = KitConfig.theme["texts"]["title"].presence || u["shortName"]
        sessions = [ make.(title, 5), make.(title, 24 * 60), make.(title, 3 * 24 * 60) ]
        SAMPLE_NAMES.first(3).each { |name| book.(sessions.first, name, "booked") }
      else
        visit = make.(u["shortName"], 0)
        later = make.(u["shortName"], 26 * 60)
        book.(visit, SAMPLE_NAMES[0], u["admit"] ? "waiting" : "booked")
        book.(later, SAMPLE_NAMES[1], "booked")
      end
      # Two paid sample orders for the host's Orders tab (live shopping, fundraising).
      KitConfig.products.first(2).each_with_index do |product, i|
        name = SAMPLE_NAMES[3 + i]
        at = now - (2 - i).minutes
        Order.create!(product_id: product["id"], product_name: product["name"], quantity: 1, amount: product["price"],
                      currency: product["currency"], buyer_name: name, buyer_email: sample_email(name), status: "paid",
                      created_at: at, updated_at: at, paid_at: at, token_hash: sha256(new_token))
      end
    end
    Setting.put("seeded", KitTime.iso(now))
  end

  # ---- Public endpoints ------------------------------------------------------------------------------------------

  def valid_date?(date)
    m = /\A(\d{4})-(\d{2})-(\d{2})\z/.match(date.to_s)
    m.present? && Date.valid_date?(m[1].to_i, m[2].to_i, m[3].to_i)
  end

  # Free times on a day: every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays, future only.
  def slots(date)
    raise KitError.new("invalid_date", "Use a date like 2026-12-30.", 422) unless valid_date?(date)
    ensure_seeded
    zone = KitConfig.timezone
    duration = [ 5, use_case["session"]["durationMin"].to_i ].max
    weekend = KitTime.local(KitTime.zoned(date, 12, 0, zone), zone).wday.in?([ 0, 6 ])
    taken = KitSession.joins(:bookings).where(kind: "slot").where.not(bookings: { status: "cancelled" })
                      .pluck(:starts_at).to_set { |t| KitTime.iso(t) }
    now = KitTime.now
    out = []
    minutes = 9 * 60
    while !weekend && minutes + duration <= 17 * 60
      at = KitTime.zoned(date, minutes / 60, minutes % 60, zone)
      out << { "startsAt" => KitTime.iso(at), "available" => !taken.include?(KitTime.iso(at)) } if at > now
      minutes += duration
    end
    { "date" => date, "timezone" => zone, "slots" => out }
  end

  # Upcoming and live classes / webinars, soonest first.
  def sessions
    ensure_seeded
    now = KitTime.now
    found = KitSession.where(kind: %w[group webinar]).where.not(status: "ended").order(:starts_at)
    { "sessions" => found.select { |s| s.ends_at > now }.map(&:as_contract) }
  end

  def create_booking(data)
    ensure_seeded
    u = use_case
    kind = KitConfig.session_kind
    name = text_of(data["name"]).strip[0, 60]
    email = text_of(data["email"]).strip.downcase
    raise KitError.new("invalid", "Please enter your name.", 422) if name.empty?
    if (kind != "queue" || email.present?) && !EMAIL.match?(email)
      raise KitError.new("invalid", "Please enter a valid e-mail address.", 422)
    end
    guest_token = new_token
    # Paid use cases: the booking holds its place unpaid; joining needs it paid (contract › Payments).
    p = KitConfig.paid_bookings? ? KitConfig.payment : nil

    booking = ApplicationRecord.transaction do
      now = KitTime.now
      session =
        case kind
        when "slot"
          at = KitTime.parse(data["startsAt"])
          raise KitError.new("invalid_slot", "Please pick one of the free times.", 422) if at.nil? || at < now || !slot_offered?(at)
          clash = KitSession.joins(:bookings).where(kind: "slot", starts_at: at).where.not(bookings: { status: "cancelled" }).exists?
          raise KitError.new("taken", "Someone just booked this time. Please pick another.", 409) if clash
          KitSession.create!(title: u["shortName"], kind: kind, starts_at: at, duration_min: u["session"]["durationMin"], capacity: 1, status: "scheduled")
        when "queue"
          KitSession.create!(title: u["shortName"], kind: kind, starts_at: now, duration_min: u["session"]["durationMin"], capacity: 1, status: "scheduled")
        else
          found = KitSession.find_by(id: text_of(data["sessionId"]), kind: kind)
          raise KitError.new("not_found", "This session is not available any more.", 404) if found.nil? || found.ends_at < now
          raise KitError.new("full", u["copy"]["book"]["full"].presence || "This session is full.", 409) if found.active_count >= found.capacity
          found
        end
      session.bookings.create!(
        name: name, email: email, notes: text_of(data["notes"]).strip[0, 500], status: kind == "queue" ? "waiting" : "booked",
        token_hash: sha256(guest_token), payment_status: p ? "unpaid" : "none", amount: p&.dig("price"), currency: p&.dig("currency")
      )
    end

    # Live mode: the Meet Hour meeting is scheduled at once (the host dashboard shows "Scheduled on Meet Hour").
    if live?
      ensure_meeting(booking.session)
      if kind == "webinar" && booking.session.meeting_id.present? && email.present?
        begin
          MeetHour.add_registrant(booking.session.meeting_id, name, email)
        rescue MeetHourError
          nil # Registration on Meet Hour is a bonus (reminder e-mails); the kit's own booking stands.
        end
      end
    end

    { "booking" => booking.reload.as_contract, "session" => booking.session.reload.as_contract, "guestToken" => guest_token }
  end

  def slot_offered?(at)
    local_day = KitTime.local(at, KitConfig.timezone).strftime("%Y-%m-%d")
    slots(local_day)["slots"].any? { |s| s["startsAt"] == KitTime.iso(at) }
  end

  def guest_booking(booking_id, token)
    b = Booking.find_by(id: booking_id.to_s)
    raise KitError.new("not_found", "This booking was not found.", 404) unless b && token.present? && same?(b.token_hash, sha256(token))
    b
  end

  def get_booking(booking_id, token)
    b = sync_booking_payment(guest_booking(booking_id, token))
    { "booking" => b.as_contract, "session" => b.session.as_contract }
  end

  def checkin(booking_id, token)
    b = guest_booking(booking_id, token)
    b.update!(status: "waiting") if b.status == "booked"
    { "booking" => b.as_contract }
  end

  def join(booking_id, token)
    b = guest_booking(booking_id, token)
    s = b.session
    u = use_case
    now = KitTime.now
    raise KitError.new("cancelled", "This booking was cancelled.", 409) if b.status == "cancelled"
    b = sync_booking_payment(b)
    if b.payment_status == "unpaid"
      raise KitError.new("payment_required", u.dig("copy", "pay", "required").presence || "Please pay to join.", 402)
    end
    raise KitError.new("not_admitted", "Please wait to be let in.", 409) if u["admit"] && !%w[admitted joined].include?(b.status)
    if !u["admit"] && live?
      if now < s.starts_at - KitConfig.join_early_minutes.minutes
        raise KitError.new("too_early", "It is too early to join.", 409, { "startsAt" => KitTime.iso(s.starts_at) })
      end
      raise KitError.new("ended", "This session has ended.", 409) if now > s.ends_at
    end
    # Id and role come from the booking, never from the request body.
    answer = meeting_join(s, "guest", b.name, b.email, "guest-#{b.id}")
    b.update!(status: "joined")
    { "join" => answer }
  end

  # Create the Meet Hour meeting for a session when it has none yet (live mode).
  def ensure_meeting(session)
    return if session.meeting_id.present?
    passcode = SecureRandom.urlsafe_base64(6).gsub(/[^A-Za-z0-9]/, "x")[0, 8]
    created =
      if session.kind == "webinar"
        MeetHour.schedule_webinar(session.title, session.starts_at, session.duration_min)
      else
        MeetHour.schedule_meeting(session.title, session.starts_at, session.duration_min, passcode,
                                  Conference.settings["meetingOptions"], ghost_owner: observer_use_case?)
      end
    session.update!(meeting_id: created[:meeting_id], passcode: created[:passcode].presence || passcode)
  end

  def observer_use_case? = use_case["observer"] == true

  # The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. Roles:
  # host (moderator), guest (participant) and observer (the silent observer: the ghost toolbar; live: the owner's own
  # e-mail on a ghost_owner meeting, so Meet Hour hides them; demo: a visible guest named "<name> (observer)").
  def meeting_join(session, role, name, email, user_id)
    observer = role == "observer"
    conf = observer ? Conference.for_observer : Conference.settings
    ui = Conference.ui_config(conf)
    config = Conference.config_for(conf)
    conference = Conference.for_join(conf)
    if observer
      # In the meeting itself: microphone and camera off from the start (the ghost toolbar has no buttons for them),
      # and in the mobile apps no invite, recording or live streaming.
      conference["config"] = conf["config"].merge("startWithAudioMuted" => true, "startWithVideoMuted" => true)
      conference["featureFlags"] = conference["featureFlags"].merge("invite.enabled" => false, "recording.enabled" => false,
                                                                     "live-streaming.enabled" => false)
      name = "#{name} (observer)" if KitConfig.demo?
    end
    base = {
      "domain" => KitConfig.domain, "displayName" => name, "role" => role,
      "scriptUrl" => "#{KitConfig.api_base}/libs/#{KitConfig.sdk_release}/external_api.min.js", "apiBase" => KitConfig.api_base,
      "conference" => conference
    }

    if KitConfig.demo?
      # The demo token knows host and guest only (no ghost mode): the observer joins as a guest and is visible.
      demo_role = role == "host" ? "host" : "guest"
      valid = session.meeting_id.present? && session.demo_expires_at.present? && session.demo_expires_at > KitTime.now + 30.seconds
      demo = ->(meeting_id) do
        MeetHour.demo_token(demo_role, name, meeting_id: meeting_id, options: conf["meetingOptions"], ui: ui, config: conf["config"])
      end
      t = begin
        demo.(valid ? session.meeting_id : nil)
      rescue MeetHourError => e
        raise unless e.reason == "unknown_meeting"
        demo.(nil)
      end
      session.update!(meeting_id: t[:meeting_id], passcode: t[:passcode], demo_expires_at: KitTime.parse(t[:expires_at]))
      # The meeting runs on the conference the demo service issued the token for.
      domain = t[:domain].presence || KitConfig.domain
      answer = base.merge(
        "domain" => domain, "meetingId" => t[:meeting_id], "jwt" => t[:jwt], "passcode" => t[:passcode],
        "apiKey" => t[:api_key].to_s, "demo" => true, "expiresAt" => t[:expires_at],
        "joinUrl" => MeetHour.join_url(domain, t[:meeting_id], t[:passcode], t[:jwt])
      )
      answer["observerVisible"] = true if observer
      return answer
    end

    ensure_meeting(session)
    jwt =
      if observer then MeetHour.observer_token(session.meeting_id, name, ui, config)
      elsif session.kind == "webinar" then MeetHour.webinar_token(session.meeting_id, role == "host", name, email, user_id)
      else MeetHour.join_token(session.meeting_id, user_id, name, email, role == "host", ui, config)
      end
    answer = base.merge(
      "meetingId" => session.meeting_id, "jwt" => jwt, "passcode" => session.passcode.to_s, "apiKey" => KitConfig.api_key,
      "demo" => false, "expiresAt" => KitTime.iso(session.ends_at),
      "joinUrl" => MeetHour.join_url(KitConfig.domain, session.meeting_id, session.passcode.to_s, jwt)
    )
    answer["observerVisible"] = false if observer
    answer
  end

  # ---- Payments (contract › Use case features › Payments) --------------------------------------------------------

  # Pay for a booking: test payments mark it paid at once; with Stripe, a Checkout Session whose url the guest opens
  # (checkoutUrl). Already paid: the booking as it is, no new checkout.
  def pay(booking_id, token, return_url, origin)
    b = guest_booking(booking_id, token)
    raise KitError.new("no_payment", "This booking needs no payment.", 409) if b.payment_status.blank? || b.payment_status == "none"
    b = sync_booking_payment(b)
    return { "booking" => b.as_contract } if b.payment_status == "paid"
    if KitConfig.payment_provider == "test"
      mark_booking_paid(b.id)
      return { "booking" => b.reload.as_contract }
    end
    label = KitConfig.payment&.dig("label").to_s
    title = b.session.title
    checkout = StripeCheckout.create_checkout(
      reference: b.id, metadata_key: "booking_id", name: label.present? ? "#{label}: #{title}" : title,
      unit_amount: b.amount.to_i, currency: b.currency.to_s, quantity: 1, email: b.email,
      return_url: return_url_for(return_url, origin, "/visit/#{b.id}/waiting")
    )
    b.update!(checkout_id: checkout[:id])
    { "booking" => b.as_contract, "checkoutUrl" => checkout[:url] }
  end

  # GET /api/kit/products: the products for sale (use cases with payment.mode "products", else none).
  def products(origin)
    base = origin.chomp("/")
    { "products" => KitConfig.products.map { |p| p.merge("imageUrl" => p["imageUrl"].start_with?("/") ? base + p["imageUrl"] : p["imageUrl"]) } }
  end

  def quantity(value)
    return 1 if value.nil?
    n = case value
    when Integer then value
    when String then value.strip.match?(/\A[+-]?\d+\z/) ? value.strip.to_i : nil
    end
    n && n.between?(1, 10) ? n : nil
  end

  # Buy a product (or give): amount = price × quantity; the buyer reads the order back with its orderToken.
  def create_order(data, origin)
    product_id = text_of(data["productId"])
    product = KitConfig.products.find { |p| product_id.present? && p["id"] == product_id }
    raise KitError.new("not_found", "This product was not found.", 404) unless product
    qty = quantity(data["quantity"])
    raise KitError.new("invalid", "Please choose a quantity from 1 to 10.", 422) unless qty
    name = text_of(data["name"]).strip[0, 60]
    email = text_of(data["email"]).strip.downcase
    raise KitError.new("invalid", "Please enter your name.", 422) if name.empty?
    raise KitError.new("invalid", "Please enter a valid e-mail address.", 422) unless EMAIL.match?(email)
    order_token = new_token
    order = Order.create!(product_id: product["id"], product_name: product["name"], quantity: qty, amount: product["price"] * qty,
                          currency: product["currency"], buyer_name: name, buyer_email: email, status: "unpaid",
                          token_hash: sha256(order_token))
    if KitConfig.payment_provider == "test"
      mark_order_paid(order.id)
      return { "order" => order.reload.as_contract, "orderToken" => order_token }
    end
    checkout = StripeCheckout.create_checkout(
      reference: order.id, metadata_key: "order_id", name: product["name"], unit_amount: product["price"],
      currency: product["currency"], quantity: qty, email: email,
      return_url: return_url_for(data["returnUrl"], origin, "/?order=#{order.id}")
    )
    order.update!(checkout_id: checkout[:id])
    { "order" => order.as_contract, "orderToken" => order_token, "checkoutUrl" => checkout[:url] }
  end

  def get_order(order_id, token)
    o = Order.find_by(id: order_id.to_s)
    raise KitError.new("not_found", "This order was not found.", 404) unless o && token.present? && same?(o.token_hash, sha256(token))
    if o.status == "unpaid" && o.checkout_id.present? && KitConfig.payment_provider == "stripe" && checkout_paid?(o.checkout_id)
      mark_order_paid(o.id)
      o.reload
    end
    { "order" => o.as_contract }
  end

  # POST /api/webhooks/stripe: Stripe-Signature checked first (400 and nothing changed when it is wrong); a paid
  # checkout.session.completed marks its booking (metadata.booking_id) or order (metadata.order_id) paid.
  def receive_stripe_webhook(raw, signature)
    unless StripeCheckout.verify_signature(raw, signature, KitConfig.stripe_webhook_secret, KitTime.now.to_i)
      raise KitError.new("bad_signature", "The Stripe signature does not match.", 400)
    end
    event = parse_json(raw) { raise KitError.new("invalid", "The webhook body is not JSON.", 400) }
    event = {} unless event.is_a?(Hash)
    obj = event["data"].is_a?(Hash) && event["data"]["object"].is_a?(Hash) ? event["data"]["object"] : {}
    if %w[checkout.session.completed checkout.session.async_payment_succeeded].include?(event["type"]) && obj["payment_status"] == "paid"
      meta = obj["metadata"].is_a?(Hash) ? obj["metadata"] : {}
      mark_booking_paid(meta["booking_id"]) if meta["booking_id"].is_a?(String)
      mark_order_paid(meta["order_id"]) if meta["order_id"].is_a?(String)
    end
    { "received" => true }
  end

  # Without webhooks (local development): ask Stripe whether the booking's Checkout Session is paid.
  def sync_booking_payment(b)
    if b.payment_status == "unpaid" && b.checkout_id.present? && KitConfig.payment_provider == "stripe" && checkout_paid?(b.checkout_id)
      mark_booking_paid(b.id)
      b.reload
    end
    b
  end

  def checkout_paid?(checkout_id)
    StripeCheckout.checkout_session(checkout_id)["payment_status"] == "paid"
  rescue KitError => e
    Rails.logger.warn("Stripe: #{e.message}")
    false # Stripe not reachable: still unpaid; the next look asks again.
  end

  def mark_booking_paid(booking_id)
    now = KitTime.now
    Booking.where(id: booking_id, payment_status: "unpaid").update_all(payment_status: "paid", paid_at: now, updated_at: now)
  end

  def mark_order_paid(order_id)
    now = KitTime.now
    Order.where(id: order_id, status: "unpaid").update_all(status: "paid", paid_at: now, updated_at: now)
  end

  # Where Stripe sends the buyer back: returnUrl when it is on this kit (KIT_PUBLIC_URL, else the address the request
  # came in on), otherwise the kit's own page for that booking or order.
  def return_url_for(given, origin, fallback_path)
    base = KitConfig.public_url.presence || origin.chomp("/")
    if given.is_a?(String) && given.length <= 2000 && (given == base || given.start_with?("#{base}/", "#{base}?"))
      given
    else
      base + fallback_path
    end
  end

  # ---- Host ------------------------------------------------------------------------------------------------------

  def host_cookie_value = sha256("#{KitConfig.host_code}:meethour-kit-host")

  # The host code (X-Host-Code, mobile) or the kit_host cookie (web). No host code configured: nobody.
  def host_allowed?(code, cookie)
    host_code = KitConfig.host_code
    return false if host_code.empty?
    (!code.nil? && same?(host_code, code)) || (!cookie.nil? && same?(host_cookie_value, cookie))
  end

  def overview
    ensure_seeded
    now = KitTime.now
    waiting = Booking.where(status: "waiting").order(:created_at).includes(:session).filter_map do |b|
      s = b.session
      { "booking" => b.as_contract, "session" => s.as_contract } if s && s.ends_at > now - 1.hour
    end
    upcoming = KitSession.where.not(status: "ended").order(:starts_at).lazy.select { |s| s.ends_at > now }.first(20).map do |s|
      { "session" => s.as_contract, "bookings" => s.bookings.where.not(status: "cancelled").order(:created_at).map(&:as_contract) }
    end
    events = WebhookEvent.order(id: :desc).limit(20).map(&:as_contract)
    orders = Order.order(created_at: :desc, id: :desc).limit(20).map(&:as_contract)
    { "waiting" => waiting, "upcoming" => upcoming, "events" => events, "orders" => orders, "mode" => KitConfig.mode }
  end

  def create_session(data)
    kind = KitConfig.session_kind
    u = use_case
    raise KitError.new("invalid", "This kit books sessions from free times instead.", 422) unless %w[group webinar].include?(kind)
    title = text_of(data["title"]).strip[0, 120]
    at = KitTime.parse(data["startsAt"])
    duration = num(data["durationMin"])
    duration = u["session"]["durationMin"] if duration.zero?
    capacity = num(data["capacity"])
    capacity = u["session"]["capacity"] if capacity.zero?
    if title.empty? || at.nil? || at < KitTime.now - 1.minute
      raise KitError.new("invalid", "Enter a title and a start time in the future.", 422)
    end
    session = KitSession.create!(title: title, kind: kind, starts_at: at, duration_min: duration.clamp(5, 480).to_i,
                                 capacity: capacity.clamp(1, 10_000).to_i, status: "scheduled")
    ensure_meeting(session) if live?
    { "session" => session.reload.as_contract }
  end

  def admit(booking_id)
    b = Booking.find_by(id: booking_id.to_s)
    raise KitError.new("not_found", "This booking was not found.", 404) unless b
    b.update!(status: "admitted")
    { "booking" => b.as_contract }
  end

  def host_join(session_id, name = nil)
    s = KitSession.find_by(id: session_id.to_s)
    raise KitError.new("not_found", "This session was not found.", 404) unless s
    display = (text_of(name).presence || use_case["hostLabel"])[0, 60]
    answer = meeting_join(s, "host", display, nil, "host")
    s.update!(status: "live")
    { "join" => answer }
  end

  # Observe silently (use cases with observer: true): a join with the read-only ghost toolbar.
  def host_observe(session_id, name = nil)
    raise KitError.new("not_found", "This kit has no silent observer.", 404) unless observer_use_case?
    s = KitSession.find_by(id: session_id.to_s)
    raise KitError.new("not_found", "This session was not found.", 404) unless s
    display = (text_of(name).presence || use_case["hostLabel"])[0, 48]
    { "join" => meeting_join(s, "observer", display, KitConfig.username, "observer") }
  end

  def host_contacts
    return { "contacts" => MeetHour.contacts } if live?
    { "contacts" => SAMPLE_NAMES.each_with_index.map { |n, i| { "id" => "demo-#{i + 1}", "name" => n, "email" => sample_email(n) } } }
  end

  def host_recordings
    { "recordings" => live? ? MeetHour.recordings : [] }
  end

  # ---- Webhooks --------------------------------------------------------------------------------------------------

  def scalar(value)
    case value
    when true then "true"
    when false then "false"
    when String, Numeric then value.to_s
    end
  end

  # JSON from a raw body; the block runs when it is not JSON (or not UTF-8).
  def parse_json(raw)
    text = raw.to_s.dup.force_encoding(Encoding::UTF_8)
    return yield unless text.valid_encoding?
    JSON.parse(text)
  rescue JSON::ParserError
    yield
  end

  # Record a webhook from Meet Hour after checking its signature.
  def receive_webhook(raw, signature)
    raise KitError.new("bad_signature", "The webhook signature does not match.", 401) unless MeetHour.verify_signature(raw, signature, KitConfig.webhook_secret)
    body = parse_json(raw) { raise KitError.new("invalid", "The webhook body is not JSON.", 422) }
    body = {} unless body.is_a?(Hash)
    data = body["data"]
    found = data.is_a?(Hash) ? (data["meeting_id"].nil? ? data["room"] : data["meeting_id"]) : nil
    meeting_id = scalar(found) || ""
    event_type = scalar(body["event_type"]).presence || "unknown"
    ApplicationRecord.transaction do
      WebhookEvent.create!(event_id: (scalar(body["event_id"]).presence || ApplicationRecord.new_id("e"))[0, 128],
                           event_type: event_type[0, 64], meeting_id: meeting_id[0, 128], received_at: KitTime.now,
                           verified: true, data: data)
      keep = WebhookEvent.order(id: :desc).offset(WebhookEvent::KEEP).limit(1).pick(:id)
      WebhookEvent.where(id: ..keep).delete_all if keep
      KitSession.where(meeting_id: meeting_id).update_all(status: "live") if event_type == "join_meeting" && meeting_id.present?
    end
    { "ok" => true }
  end

  # A signed sample event, sent to this kit's own receiver (its listening address), so the host sees the webhook path
  # work. When the server cannot reach itself (a proxy or firewall in between), the same signed body is checked
  # in-process.
  def webhook_test(receiver_url)
    body = JSON.generate({
      "event_type" => "test", "event_id" => ApplicationRecord.new_id("e"), "timestamp" => KitTime.now.to_i,
      "data" => { "meeting_id" => "TEST", "message" => "Webhook test from the kit" }
    })
    signature = MeetHour.sign(body, KitConfig.webhook_secret)
    failed = KitError.new("webhook_failed", "The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.", 502)
    begin
      res = KitHttp.request(:post, receiver_url, { "Content-Type" => "application/json", "Accept" => "application/json", "X-Signature" => signature },
                            body, open_timeout: 3, read_timeout: 10)
      raise failed unless res.status.between?(200, 299)
    rescue KitHttp::Unreachable
      begin
        receive_webhook(body, signature)
      rescue KitError
        raise failed
      end
    end
    { "event" => WebhookEvent.order(id: :desc).first&.as_contract }
  end
end
