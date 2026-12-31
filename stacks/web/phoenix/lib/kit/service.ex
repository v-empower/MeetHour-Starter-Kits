defmodule Kit.Service do
  @moduledoc """
  The kit API's logic (contract/kit-api.md): slots, sessions, bookings, waiting room, joining, payments (paid bookings,
  products and orders), the silent observer, the host dashboard and webhooks. The controllers call these functions;
  nothing here knows about HTTP requests. Refusals raise Kit.Error (an HTTP status and an error code).
  """
  require Logger

  alias Kit.{Clock, Config, Conference, MeetHour, MeetHourError, Store, Stripe}

  @sample_names ["Jordan Reyes", "Priya Nair", "Sam Okafor", "Lena Fischer", "Mateo García", "Aiko Tanaka"]
  @email ~r/^[^\s@]+@[^\s@]+\.[^\s@]+$/

  # ---- Helpers -------------------------------------------------------------------------------------------------------

  defp error(code, message, status, extra \\ %{}), do: raise(Kit.Error.new(code, message, status, extra))

  def random_token(bytes \\ 32), do: Base.url_encode64(:crypto.strong_rand_bytes(bytes), padding: false)
  def new_id(prefix), do: "#{prefix}_#{random_token(6)}"
  def sha256(value), do: :crypto.hash(:sha256, value) |> Base.encode16(case: :lower)
  defp same?(a, b), do: Plug.Crypto.secure_compare(a, b)

  @doc "A request value as text (numbers too); anything else is empty."
  def text_of(value) when is_binary(value), do: value
  def text_of(value) when is_integer(value) or is_float(value), do: to_string(value)
  def text_of(_), do: ""

  defp num(value) when is_number(value), do: value

  defp num(value) when is_binary(value) do
    case Float.parse(String.trim(value)) do
      {n, ""} -> n
      _ -> 0
    end
  end

  defp num(_), do: 0

  defp sample_email(name), do: "#{name |> String.split(" ") |> hd() |> String.downcase()}@example.com"

  defp booking(data, id), do: Store.find(data, "bookings", id)
  defp session(data, id), do: Store.find(data, "sessions", id)

  defp ends_at_ms(s), do: Clock.ms(s["starts_at"]) + s["duration_min"] * 60_000

  defp active_count(data, session_id),
    do: Enum.count(data["bookings"], &(&1["session_id"] == session_id and &1["status"] != "cancelled"))

  # ---- What browsers and apps see (contract › Objects) ---------------------------------------------------------------

  def session_public(data, s) do
    status = if s["status"] == "scheduled" and ends_at_ms(s) < Clock.now_ms(), do: "ended", else: s["status"]

    %{
      id: s["id"],
      title: s["title"],
      kind: s["kind"],
      startsAt: s["starts_at"],
      durationMin: s["duration_min"],
      capacity: s["capacity"],
      seatsLeft: max(0, s["capacity"] - active_count(data, s["id"])),
      status: status,
      hasMeeting: s["meeting_id"] not in [nil, ""]
    }
  end

  def booking_public(b) do
    paid = b["payment_status"] not in ["none", nil, ""]

    %{
      id: b["id"],
      sessionId: b["session_id"],
      name: b["name"],
      email: b["email"],
      notes: b["notes"] || "",
      status: b["status"],
      paymentStatus: b["payment_status"] || "none",
      amount: if(paid, do: b["amount"] || 0),
      currency: if(paid, do: b["currency"]),
      createdAt: b["created_at"],
      updatedAt: b["updated_at"]
    }
  end

  def order_public(o) do
    %{
      id: o["id"],
      productId: o["product_id"],
      productName: o["product_name"],
      quantity: o["quantity"],
      amount: o["amount"],
      currency: o["currency"],
      buyerName: o["buyer_name"],
      buyerEmail: o["buyer_email"],
      status: o["status"],
      createdAt: o["created_at"],
      paidAt: o["paid_at"]
    }
  end

  def event_public(e) do
    %{
      id: e["event_id"],
      type: e["type"],
      meetingId: e["meeting_id"],
      receivedAt: e["received_at"],
      verified: e["verified"] == true,
      data: e["data"]
    }
  end

  defp new_session(title, kind, starts_at, duration_min, capacity) do
    %{
      "id" => new_id("s"),
      "title" => title,
      "kind" => kind,
      "starts_at" => starts_at,
      "duration_min" => trunc(duration_min),
      "capacity" => trunc(capacity),
      "status" => "scheduled",
      "created_at" => Clock.now(),
      "meeting_id" => nil,
      "passcode" => nil,
      "demo_expires_at" => nil
    }
  end

  defp new_booking(session_id, name, email, status, payment, token_hash) do
    now = Clock.now()

    %{
      "id" => new_id("b"),
      "session_id" => session_id,
      "name" => name,
      "email" => email,
      "notes" => "",
      "status" => status,
      "created_at" => now,
      "updated_at" => now,
      "token_hash" => token_hash,
      "payment_status" => if(payment, do: "unpaid", else: "none"),
      "amount" => payment && payment["price"],
      "currency" => payment && payment["currency"],
      "checkout_id" => nil,
      "paid_at" => nil
    }
  end

  # ---- Sample data ---------------------------------------------------------------------------------------------------

  @doc "Sample data for demo mode, relative to now (once per store)."
  def ensure_seeded do
    if !Store.setting("seeded"), do: Store.update(&seed/1)
    :ok
  end

  defp seed(%{"settings" => %{"seeded" => _}} = data), do: data

  defp seed(data) do
    u = Config.use_case()
    t = Config.theme()
    kind = Config.session_kind()
    now = Clock.now_ms()
    # The next 5 minutes from now, plus the given minutes.
    start = fn minutes -> Clock.iso(ceil_div(now + minutes * 60_000, 300_000) * 300_000) end

    mk = fn title, minutes ->
      new_session(title, kind, start.(minutes), u["session"]["durationMin"], u["session"]["capacity"])
    end

    # Sample bookings of paid use cases are paid already.
    p = if Config.paid_bookings?(), do: Config.payment()

    book = fn s, name, status ->
      new_booking(s["id"], name, sample_email(name), status, p, sha256(random_token(24)))
      |> Map.merge(if p, do: %{"payment_status" => "paid", "paid_at" => Clock.iso(now)}, else: %{})
    end

    {sessions, bookings} =
      cond do
        Config.mode() != "demo" ->
          {[], []}

        kind in ["group", "webinar"] ->
          title = t["texts"]["title"] || u["shortName"]
          sessions = [mk.(title, 5), mk.(title, 24 * 60), mk.(title, 3 * 24 * 60)]
          {sessions, for(name <- Enum.take(@sample_names, 3), do: book.(hd(sessions), name, "booked"))}

        true ->
          visit = mk.(u["shortName"], 0)
          later = mk.(u["shortName"], 26 * 60)

          {[visit, later],
           [
             book.(visit, Enum.at(@sample_names, 0), if(u["admit"], do: "waiting", else: "booked")),
             book.(later, Enum.at(@sample_names, 1), "booked")
           ]}
      end

    # Two paid sample orders for the host's Orders tab (live shopping, fundraising).
    orders =
      if Config.mode() == "demo" do
        for {product, i} <- Enum.with_index(Enum.take(Config.products(), 2)) do
          name = Enum.at(@sample_names, 3 + i)
          at = Clock.iso(now - (2 - i) * 60_000)

          %{
            "id" => new_id("o"),
            "product_id" => product["id"],
            "product_name" => product["name"],
            "quantity" => 1,
            "amount" => product["price"],
            "currency" => product["currency"],
            "buyer_name" => name,
            "buyer_email" => sample_email(name),
            "status" => "paid",
            "created_at" => at,
            "paid_at" => at,
            "token_hash" => sha256(random_token(24)),
            "checkout_id" => nil
          }
        end
      else
        []
      end

    data
    |> Map.update!("sessions", &(&1 ++ sessions))
    |> Map.update!("bookings", &(&1 ++ bookings))
    |> Map.update!("orders", &(&1 ++ orders))
    |> put_in(["settings", "seeded"], Clock.iso(now))
  end

  defp ceil_div(a, b), do: div(a + b - 1, b)

  # ---- Public endpoints ----------------------------------------------------------------------------------------------

  defp valid_date?(date), do: Regex.match?(~r/^\d{4}-\d{2}-\d{2}$/, date) and match?({:ok, _}, Date.from_iso8601(date))

  @doc "Free times on a day: every durationMin from 09:00 to 17:00 in KIT_TIMEZONE, weekdays, future only."
  def slots(date) do
    if not valid_date?(date), do: error("invalid_date", "Use a date like 2026-12-30.", 422)
    ensure_seeded()
    data = Store.all()
    duration = max(5, trunc(Config.use_case()["session"]["durationMin"]))
    tz = Config.timezone()
    weekend = Date.day_of_week(Clock.local(Clock.zoned(date, 12, 0, tz), tz)) >= 6

    taken =
      for s <- data["sessions"],
          s["kind"] == "slot",
          active_count(data, s["id"]) > 0,
          into: MapSet.new(),
          do: s["starts_at"]

    now = Clock.now_ms()

    slots =
      if weekend do
        []
      else
        for minutes <- Stream.iterate(9 * 60, &(&1 + duration)) |> Enum.take_while(&(&1 + duration <= 17 * 60)),
            at = Clock.zoned(date, div(minutes, 60), rem(minutes, 60), tz),
            at > now do
          %{startsAt: Clock.iso(at), available: not MapSet.member?(taken, Clock.iso(at))}
        end
      end

    %{date: date, timezone: tz, slots: slots}
  end

  @doc "Upcoming and live classes / webinars, soonest first."
  def sessions do
    ensure_seeded()
    data = Store.all()
    now = Clock.now_ms()

    found =
      data["sessions"]
      |> Enum.filter(&(&1["kind"] in ["group", "webinar"] and &1["status"] != "ended" and ends_at_ms(&1) > now))
      |> Enum.sort_by(& &1["starts_at"])

    %{sessions: Enum.map(found, &session_public(data, &1))}
  end

  def create_booking(body) do
    ensure_seeded()
    u = Config.use_case()
    kind = Config.session_kind()
    name = body["name"] |> text_of() |> String.trim() |> String.slice(0, 60)
    email = body["email"] |> text_of() |> String.trim() |> String.downcase()
    if name == "", do: error("invalid", "Please enter your name.", 422)

    if (kind != "queue" or email != "") and not Regex.match?(@email, email),
      do: error("invalid", "Please enter a valid e-mail address.", 422)

    guest_token = random_token(32)
    # Paid use cases: the booking holds its place unpaid; joining needs it paid (contract › Payments).
    p = if Config.paid_bookings?(), do: Config.payment()
    now = Clock.now_ms()

    starts_at =
      if kind == "slot" do
        ms = Clock.parse(body["startsAt"])
        at = ms && Clock.iso(ms)
        if !at or ms < now or !slot_offered?(at), do: error("invalid_slot", "Please pick one of the free times.", 422)
        at
      end

    {booking_id, session_id} =
      Store.transaction(fn data ->
        {session, data} =
          case kind do
            "slot" ->
              clash =
                Enum.any?(
                  data["sessions"],
                  &(&1["kind"] == "slot" and &1["starts_at"] == starts_at and active_count(data, &1["id"]) > 0)
                )

              if clash, do: error("taken", "Someone just booked this time. Please pick another.", 409)
              s = new_session(u["shortName"], kind, starts_at, u["session"]["durationMin"], 1)
              {s, Store.put(data, "sessions", s)}

            "queue" ->
              s = new_session(u["shortName"], kind, Clock.iso(now), u["session"]["durationMin"], 1)
              {s, Store.put(data, "sessions", s)}

            _ ->
              s = session(data, text_of(body["sessionId"]))

              if !s or s["kind"] != kind or ends_at_ms(s) < now,
                do: error("not_found", "This session is not available any more.", 404)

              if active_count(data, s["id"]) >= s["capacity"],
                do: error("full", u["copy"]["book"]["full"] || "This session is full.", 409)

              {s, data}
          end

        b =
          new_booking(
            session["id"],
            name,
            email,
            if(kind == "queue", do: "waiting", else: "booked"),
            p,
            sha256(guest_token)
          )
          |> Map.put("notes", body["notes"] |> text_of() |> String.trim() |> String.slice(0, 500))

        {{b["id"], session["id"]}, Store.put(data, "bookings", b)}
      end)

    # Live mode: the Meet Hour meeting is scheduled at once (the host dashboard shows "Scheduled on Meet Hour").
    if Config.mode() == "live" do
      cond do
        kind == "webinar" ->
          ensure_meeting(session_id)
          meeting_id = Store.get("sessions", session_id)["meeting_id"]

          if meeting_id not in [nil, ""] and email != "" do
            # Registration on Meet Hour is a bonus (reminder e-mails); the kit's own booking stands.
            try do
              MeetHour.add_registrant(meeting_id, name, email)
            rescue
              MeetHourError -> :ok
            end
          end

        kind in ["slot", "queue"] ->
          ensure_meeting(session_id)

        true ->
          :ok
      end
    end

    data = Store.all()

    %{
      booking: booking_public(booking(data, booking_id)),
      session: session_public(data, session(data, session_id)),
      guestToken: guest_token
    }
  end

  defp slot_offered?(starts_at) do
    local = Clock.local(Clock.ms(starts_at), Config.timezone()) |> DateTime.to_date() |> Date.to_iso8601()
    Enum.any?(slots(local).slots, &(&1.startsAt == starts_at))
  end

  defp guest_booking(booking_id, token) do
    b = Store.get("bookings", booking_id)

    if !b or token in [nil, ""] or !same?(b["token_hash"], sha256(token)),
      do: error("not_found", "This booking was not found.", 404)

    b
  end

  def get_booking(booking_id, token) do
    b = booking_id |> guest_booking(token) |> sync_booking_payment()
    data = Store.all()
    %{booking: booking_public(b), session: session_public(data, session(data, b["session_id"]))}
  end

  def checkin(booking_id, token) do
    b = guest_booking(booking_id, token)

    if b["status"] == "booked",
      do: Store.update(&Store.change(&1, "bookings", b["id"], %{"status" => "waiting", "updated_at" => Clock.now()}))

    %{booking: booking_public(Store.get("bookings", b["id"]))}
  end

  def join(booking_id, token) do
    b = guest_booking(booking_id, token)
    s = Store.get("sessions", b["session_id"])
    u = Config.use_case()
    now = Clock.now_ms()
    if b["status"] == "cancelled", do: error("cancelled", "This booking was cancelled.", 409)
    b = sync_booking_payment(b)

    if b["payment_status"] == "unpaid",
      do: error("payment_required", get_in(u, ["copy", "pay", "required"]) || "Please pay to join.", 402)

    if u["admit"] and b["status"] not in ["admitted", "joined"],
      do: error("not_admitted", "Please wait to be let in.", 409)

    if !u["admit"] and Config.mode() == "live" do
      if now < Clock.ms(s["starts_at"]) - Config.join_early_minutes() * 60_000,
        do: error("too_early", "It is too early to join.", 409, %{startsAt: s["starts_at"]})

      if now > ends_at_ms(s), do: error("ended", "This session has ended.", 409)
    end

    # Id and role come from the booking, never from the request body.
    answer = meeting_join(s["id"], "guest", b["name"], b["email"], "guest-#{b["id"]}")
    Store.update(&Store.change(&1, "bookings", b["id"], %{"status" => "joined", "updated_at" => Clock.now()}))
    %{join: answer}
  end

  @doc "Create the Meet Hour meeting for a session when it has none yet (live mode)."
  def ensure_meeting(session_id) do
    s = Store.get("sessions", session_id)

    if s["meeting_id"] in [nil, ""] do
      passcode = random_token(6) |> String.replace(~r/[^A-Za-z0-9]/, "x") |> String.slice(0, 8)

      created =
        if s["kind"] == "webinar" do
          MeetHour.schedule_webinar(s["title"], Clock.ms(s["starts_at"]), s["duration_min"])
        else
          MeetHour.schedule_meeting(
            s["title"],
            Clock.ms(s["starts_at"]),
            s["duration_min"],
            passcode,
            Conference.settings()["meetingOptions"],
            observer_use_case?()
          )
        end

      values = %{
        "meeting_id" => created.meeting_id,
        "passcode" => if(created.passcode == "", do: passcode, else: created.passcode)
      }

      Store.update(&Store.change(&1, "sessions", session_id, values))
    end

    :ok
  end

  defp observer_use_case?, do: Config.use_case()["observer"] == true

  # The SDK join payload for a session: the demo token in demo mode, the account's own meeting in live mode. Roles:
  # host (moderator), guest (participant) and observer (the silent observer: the ghost toolbar; live: the owner's own
  # e-mail on a ghost_owner meeting, so Meet Hour hides them; demo: a visible guest named "<name> (observer)").
  defp meeting_join(session_id, role, name, email, user_id) do
    observer = role == "observer"
    conf = if observer, do: Conference.for_observer(), else: Conference.settings()
    ui = Conference.ui_config(conf)
    config = Conference.config_for(conf)
    conference = Conference.for_join(conf)
    demo = Config.mode() == "demo"

    {conference, name} =
      if observer do
        # In the meeting itself: microphone and camera off from the start (the ghost toolbar has no buttons for them),
        # and in the mobile apps no invite, recording or live streaming.
        conference =
          conference
          |> Map.put(
            "config",
            Map.merge(conf["config"], %{"startWithAudioMuted" => true, "startWithVideoMuted" => true})
          )
          |> Map.update!(
            "featureFlags",
            &Map.merge(&1, %{"invite.enabled" => false, "recording.enabled" => false, "live-streaming.enabled" => false})
          )

        {conference, if(demo, do: "#{name} (observer)", else: name)}
      else
        {conference, name}
      end

    base = %{
      domain: Config.domain(),
      displayName: name,
      role: role,
      scriptUrl: "#{Config.api_base()}/libs/#{Config.sdk_release()}/external_api.min.js",
      apiBase: Config.api_base(),
      conference: conference
    }

    if demo do
      # The demo token knows host and guest only (no ghost mode): the observer joins as a guest and is visible.
      demo_role = if role == "host", do: "host", else: "guest"
      s = Store.get("sessions", session_id)

      valid =
        s["meeting_id"] not in [nil, ""] and s["demo_expires_at"] not in [nil, ""] and
          (Clock.parse(s["demo_expires_at"]) || 0) > Clock.now_ms() + 30_000

      t =
        try do
          MeetHour.demo_token(
            demo_role,
            name,
            if(valid, do: s["meeting_id"]),
            false,
            conf["meetingOptions"],
            ui,
            conf["config"]
          )
        rescue
          e in MeetHourError ->
            if e.reason != "unknown_meeting", do: reraise(e, __STACKTRACE__)
            MeetHour.demo_token(demo_role, name, nil, false, conf["meetingOptions"], ui, conf["config"])
        end

      values = %{"meeting_id" => t.meeting_id, "passcode" => t.passcode, "demo_expires_at" => t.expires_at}
      Store.update(&Store.change(&1, "sessions", session_id, values))
      # The meeting runs on the conference the demo service issued the token for.
      domain = if t.domain == "", do: Config.domain(), else: t.domain

      base
      |> Map.merge(%{
        domain: domain,
        meetingId: t.meeting_id,
        jwt: t.jwt,
        passcode: t.passcode,
        apiKey: t.api_key || "",
        demo: true,
        expiresAt: t.expires_at,
        joinUrl: MeetHour.join_url(domain, t.meeting_id, t.passcode, t.jwt)
      })
      |> then(&if(observer, do: Map.put(&1, :observerVisible, true), else: &1))
    else
      ensure_meeting(session_id)
      s = Store.get("sessions", session_id)

      jwt =
        cond do
          observer -> MeetHour.observer_token(s["meeting_id"], name, ui, config)
          s["kind"] == "webinar" -> MeetHour.webinar_token(s["meeting_id"], role == "host", name, email, user_id)
          true -> MeetHour.join_token(s["meeting_id"], user_id, name, email, role == "host", ui, config)
        end

      passcode = s["passcode"] || ""

      base
      |> Map.merge(%{
        meetingId: s["meeting_id"],
        jwt: jwt,
        passcode: passcode,
        apiKey: Config.api_key(),
        demo: false,
        expiresAt: Clock.iso(ends_at_ms(s)),
        joinUrl: MeetHour.join_url(Config.domain(), s["meeting_id"], passcode, jwt)
      })
      |> then(&if(observer, do: Map.put(&1, :observerVisible, false), else: &1))
    end
  end

  # ---- Payments (contract › Use case features › Payments) -----------------------------------------------------------

  @doc """
  Pay for a booking: test payments mark it paid at once; with Stripe, a Checkout Session whose url the guest opens
  (checkoutUrl). Already paid: the booking as it is, no new checkout.
  """
  def pay(booking_id, token, return_url, origin) do
    b = guest_booking(booking_id, token)
    if b["payment_status"] in ["none", nil, ""], do: error("no_payment", "This booking needs no payment.", 409)
    b = sync_booking_payment(b)

    cond do
      b["payment_status"] == "paid" ->
        %{booking: booking_public(b)}

      Config.payment_provider() == "test" ->
        mark_booking_paid(b["id"])
        %{booking: booking_public(Store.get("bookings", b["id"]))}

      true ->
        label = to_string((Config.payment() || %{})["label"] || "")
        title = Store.get("sessions", b["session_id"])["title"]

        checkout =
          Stripe.create_checkout(
            b["id"],
            "booking_id",
            if(label != "", do: "#{label}: #{title}", else: title),
            b["amount"] || 0,
            to_string(b["currency"]),
            1,
            b["email"],
            return_url(return_url, origin, "/visit/#{b["id"]}/waiting")
          )

        Store.update(
          &Store.change(&1, "bookings", b["id"], %{"checkout_id" => checkout.id, "updated_at" => Clock.now()})
        )

        %{booking: booking_public(b), checkoutUrl: checkout.url}
    end
  end

  @doc "GET /api/kit/products: the products for sale (use cases with payment.mode \"products\", else none)."
  def products(origin) do
    base = String.trim_trailing(origin, "/")

    %{
      products:
        for p <- Config.products() do
          if String.starts_with?(p["imageUrl"], "/"), do: Map.put(p, "imageUrl", base <> p["imageUrl"]), else: p
        end
    }
  end

  defp quantity(nil), do: 1
  defp quantity(v) when is_integer(v) and v in 1..10, do: v

  defp quantity(v) when is_binary(v) do
    case Integer.parse(String.trim(v)) do
      {n, ""} when n in 1..10 -> n
      _ -> nil
    end
  end

  defp quantity(_), do: nil

  @doc "Buy a product (or give): amount = price × quantity; the buyer reads the order back with its orderToken."
  def create_order(body, origin) do
    product_id = text_of(body["productId"])
    product = Enum.find(Config.products(), &(product_id != "" and &1["id"] == product_id))
    if !product, do: error("not_found", "This product was not found.", 404)
    quantity = quantity(body["quantity"])
    if !quantity, do: error("invalid", "Please choose a quantity from 1 to 10.", 422)
    name = body["name"] |> text_of() |> String.trim() |> String.slice(0, 60)
    email = body["email"] |> text_of() |> String.trim() |> String.downcase()
    if name == "", do: error("invalid", "Please enter your name.", 422)
    if not Regex.match?(@email, email), do: error("invalid", "Please enter a valid e-mail address.", 422)
    order_token = random_token(32)

    order = %{
      "id" => new_id("o"),
      "product_id" => product["id"],
      "product_name" => product["name"],
      "quantity" => quantity,
      "amount" => product["price"] * quantity,
      "currency" => product["currency"],
      "buyer_name" => name,
      "buyer_email" => email,
      "status" => "unpaid",
      "created_at" => Clock.now(),
      "paid_at" => nil,
      "token_hash" => sha256(order_token),
      "checkout_id" => nil
    }

    Store.update(&Store.put(&1, "orders", order))

    if Config.payment_provider() == "test" do
      mark_order_paid(order["id"])
      %{order: order_public(Store.get("orders", order["id"])), orderToken: order_token}
    else
      checkout =
        Stripe.create_checkout(
          order["id"],
          "order_id",
          product["name"],
          product["price"],
          product["currency"],
          quantity,
          email,
          return_url(body["returnUrl"], origin, "/?order=#{order["id"]}")
        )

      Store.update(&Store.change(&1, "orders", order["id"], %{"checkout_id" => checkout.id}))
      %{order: order_public(Store.get("orders", order["id"])), orderToken: order_token, checkoutUrl: checkout.url}
    end
  end

  def get_order(order_id, token) do
    o = Store.get("orders", order_id)

    if !o or token in [nil, ""] or !same?(o["token_hash"], sha256(token)),
      do: error("not_found", "This order was not found.", 404)

    if (o["status"] == "unpaid" and o["checkout_id"]) && Config.payment_provider() == "stripe" &&
         checkout_paid?(o["checkout_id"]) do
      mark_order_paid(o["id"])
    end

    %{order: order_public(Store.get("orders", order_id))}
  end

  @doc """
  POST /api/webhooks/stripe: Stripe-Signature checked first (400 and nothing changed when it is wrong); a paid
  checkout.session.completed marks its booking (metadata.booking_id) or order (metadata.order_id) paid.
  """
  def receive_stripe_webhook(raw, signature) do
    if not Stripe.verify_signature(raw, signature, Config.stripe_webhook_secret(), div(Clock.now_ms(), 1000)),
      do: error("bad_signature", "The Stripe signature does not match.", 400)

    event =
      case Jason.decode(raw) do
        {:ok, %{} = event} -> event
        {:ok, _} -> %{}
        {:error, _} -> error("invalid", "The webhook body is not JSON.", 400)
      end

    object =
      case event["data"] do
        %{"object" => %{} = object} -> object
        _ -> %{}
      end

    if event["type"] in ["checkout.session.completed", "checkout.session.async_payment_succeeded"] and
         object["payment_status"] == "paid" do
      meta = if is_map(object["metadata"]), do: object["metadata"], else: %{}
      if is_binary(meta["booking_id"]), do: mark_booking_paid(meta["booking_id"])
      if is_binary(meta["order_id"]), do: mark_order_paid(meta["order_id"])
    end

    %{received: true}
  end

  # Without webhooks (local development): ask Stripe whether the booking's Checkout Session is paid.
  defp sync_booking_payment(b) do
    if (b["payment_status"] == "unpaid" and b["checkout_id"]) && Config.payment_provider() == "stripe" &&
         checkout_paid?(b["checkout_id"]) do
      mark_booking_paid(b["id"])
      Store.get("bookings", b["id"])
    else
      b
    end
  end

  defp checkout_paid?(checkout_id) do
    Stripe.checkout_session(checkout_id)["payment_status"] == "paid"
  rescue
    e in Kit.Error ->
      # Stripe not reachable: still unpaid; the next look asks again.
      Logger.warning("Stripe: #{e.message}")
      false
  end

  defp mark_booking_paid(booking_id) do
    Store.update(fn data ->
      case booking(data, booking_id) do
        %{"payment_status" => "unpaid"} ->
          now = Clock.now()

          Store.change(data, "bookings", booking_id, %{
            "payment_status" => "paid",
            "paid_at" => now,
            "updated_at" => now
          })

        _ ->
          data
      end
    end)
  end

  defp mark_order_paid(order_id) do
    Store.update(fn data ->
      case Store.find(data, "orders", order_id) do
        %{"status" => "unpaid"} ->
          Store.change(data, "orders", order_id, %{"status" => "paid", "paid_at" => Clock.now()})

        _ ->
          data
      end
    end)
  end

  # Where Stripe sends the buyer back: returnUrl when it is on this kit (KIT_PUBLIC_URL, else the address the request
  # came in on), otherwise the kit's own page for that booking or order.
  defp return_url(given, origin, fallback_path) do
    base = if Config.public_url() != "", do: Config.public_url(), else: String.trim_trailing(origin, "/")

    if is_binary(given) and byte_size(given) <= 2000 and
         (given == base or String.starts_with?(given, [base <> "/", base <> "?"])),
       do: given,
       else: base <> fallback_path
  end

  # ---- Host ----------------------------------------------------------------------------------------------------------

  def host_cookie_value, do: sha256("#{Config.host_code()}:meethour-kit-host")

  @doc "The host code (X-Host-Code, mobile) or the kit_host cookie (web). No host code configured: nobody."
  def host_allowed?(code, cookie) do
    host_code = Config.host_code()

    host_code != "" and
      ((is_binary(code) and same?(host_code, code)) or (is_binary(cookie) and same?(host_cookie_value(), cookie)))
  end

  def overview do
    ensure_seeded()
    data = Store.all()
    now = Clock.now_ms()

    waiting =
      for b <- Enum.sort_by(data["bookings"], & &1["created_at"]),
          b["status"] == "waiting",
          s = session(data, b["session_id"]),
          s && ends_at_ms(s) > now - 60 * 60_000,
          do: %{booking: booking_public(b), session: session_public(data, s)}

    upcoming =
      data["sessions"]
      |> Enum.filter(&(&1["status"] != "ended" and ends_at_ms(&1) > now))
      |> Enum.sort_by(& &1["starts_at"])
      |> Enum.take(20)
      |> Enum.map(fn s ->
        bookings =
          data["bookings"]
          |> Enum.filter(&(&1["session_id"] == s["id"] and &1["status"] != "cancelled"))
          |> Enum.sort_by(& &1["created_at"])

        %{session: session_public(data, s), bookings: Enum.map(bookings, &booking_public/1)}
      end)

    events = data["events"] |> Enum.sort_by(& &1["seq"], :desc) |> Enum.take(20) |> Enum.map(&event_public/1)

    orders =
      data["orders"] |> Enum.sort_by(&{&1["created_at"], &1["id"]}, :desc) |> Enum.take(20) |> Enum.map(&order_public/1)

    %{waiting: waiting, upcoming: upcoming, events: events, orders: orders, mode: Config.mode()}
  end

  def create_session(body) do
    kind = Config.session_kind()
    u = Config.use_case()
    if kind not in ["group", "webinar"], do: error("invalid", "This kit books sessions from free times instead.", 422)
    title = body["title"] |> text_of() |> String.trim() |> String.slice(0, 120)
    ms = Clock.parse(body["startsAt"])
    duration_min = trunc(max(5, min(480, nonzero(num(body["durationMin"]), u["session"]["durationMin"]))))
    capacity = trunc(max(1, min(10_000, nonzero(num(body["capacity"]), u["session"]["capacity"]))))

    if title == "" or ms == nil or ms < Clock.now_ms() - 60_000,
      do: error("invalid", "Enter a title and a start time in the future.", 422)

    s = new_session(title, kind, Clock.iso(ms), duration_min, capacity)
    Store.update(&Store.put(&1, "sessions", s))
    if Config.mode() == "live", do: ensure_meeting(s["id"])
    data = Store.all()
    %{session: session_public(data, session(data, s["id"]))}
  end

  defp nonzero(n, fallback) when n == 0, do: fallback
  defp nonzero(n, _), do: n

  def admit(booking_id) do
    if !Store.get("bookings", booking_id), do: error("not_found", "This booking was not found.", 404)
    Store.update(&Store.change(&1, "bookings", booking_id, %{"status" => "admitted", "updated_at" => Clock.now()}))
    %{booking: booking_public(Store.get("bookings", booking_id))}
  end

  def host_join(session_id, name \\ nil) do
    s = Store.get("sessions", session_id)
    if !s, do: error("not_found", "This session was not found.", 404)
    display = String.slice(nonempty(text_of(name), Config.use_case()["hostLabel"]), 0, 60)
    answer = meeting_join(s["id"], "host", display, nil, "host")
    Store.update(&Store.change(&1, "sessions", s["id"], %{"status" => "live"}))
    %{join: answer}
  end

  @doc "Observe silently (use cases with observer: true): a join with the read-only ghost toolbar."
  def host_observe(session_id, name \\ nil) do
    if !observer_use_case?(), do: error("not_found", "This kit has no silent observer.", 404)
    s = Store.get("sessions", session_id)
    if !s, do: error("not_found", "This session was not found.", 404)
    display = String.slice(nonempty(text_of(name), Config.use_case()["hostLabel"]), 0, 48)
    %{join: meeting_join(s["id"], "observer", display, Config.username(), "observer")}
  end

  defp nonempty("", fallback), do: fallback
  defp nonempty(value, _), do: value

  def host_contacts do
    if Config.demo?() do
      %{
        contacts:
          for({n, i} <- Enum.with_index(@sample_names), do: %{id: "demo-#{i + 1}", name: n, email: sample_email(n)})
      }
    else
      %{contacts: MeetHour.contacts()}
    end
  end

  def host_recordings, do: %{recordings: if(Config.demo?(), do: [], else: MeetHour.recordings())}

  # ---- Webhooks ------------------------------------------------------------------------------------------------------

  defp scalar(true), do: "true"
  defp scalar(false), do: "false"
  defp scalar(v) when is_binary(v) or is_number(v), do: to_string(v)
  defp scalar(_), do: nil

  @doc "Record a webhook from Meet Hour after checking its signature."
  def receive_webhook(raw, signature) do
    if not MeetHour.verify_signature(raw, signature, Config.webhook_secret()),
      do: error("bad_signature", "The webhook signature does not match.", 401)

    body =
      case Jason.decode(raw) do
        {:ok, %{} = body} -> body
        {:ok, _} -> %{}
        {:error, _} -> error("invalid", "The webhook body is not JSON.", 422)
      end

    data = body["data"]
    found = if is_map(data), do: if(data["meeting_id"] != nil, do: data["meeting_id"], else: data["room"])
    meeting_id = scalar(found) || ""
    event_id = scalar(body["event_id"]) || new_id("e")
    event_type = scalar(body["event_type"]) || "unknown"

    Store.update(fn store ->
      seq = store["seq"] + 1

      event = %{
        "seq" => seq,
        "event_id" => String.slice(event_id, 0, 128),
        "type" => String.slice(event_type, 0, 64),
        "meeting_id" => String.slice(meeting_id, 0, 128),
        "received_at" => Clock.now(),
        "verified" => true,
        "data" => data
      }

      # Only the latest 200 events are kept.
      events = Enum.take(store["events"] ++ [event], -200)

      sessions =
        if event_type == "join_meeting" and meeting_id != "",
          do:
            Enum.map(
              store["sessions"],
              &if(&1["meeting_id"] == meeting_id, do: Map.put(&1, "status", "live"), else: &1)
            ),
          else: store["sessions"]

      %{store | "seq" => seq, "events" => events, "sessions" => sessions}
    end)

    %{ok: true}
  end

  @doc """
  A signed sample event, sent to this kit's own receiver (its listening address), so the host sees the webhook path
  work. When the server cannot reach itself (a proxy or firewall in between), the same signed body is checked
  in-process.
  """
  def webhook_test(receiver_url) do
    body =
      Jason.encode!(%{
        event_type: "test",
        event_id: new_id("e"),
        timestamp: div(Clock.now_ms(), 1000),
        data: %{meeting_id: "TEST", message: "Webhook test from the kit"}
      })

    signature = MeetHour.sign(body, Config.webhook_secret())
    failed = Kit.Error.new("webhook_failed", "The test webhook was not accepted. Check MEETHOUR_WEBHOOK_SECRET.", 502)
    headers = [{"content-type", "application/json"}, {"x-signature", signature}]

    case Kit.HTTP.request(:post, receiver_url, body: body, headers: headers) do
      {:ok, status, _} when status in 200..299 ->
        :ok

      {:ok, _, _} ->
        raise failed

      {:error, _} ->
        try do
          receive_webhook(body, signature)
        rescue
          Kit.Error -> reraise failed, __STACKTRACE__
        end
    end

    event = Store.all()["events"] |> Enum.max_by(& &1["seq"], fn -> nil end)
    %{event: event && event_public(event)}
  end
end
