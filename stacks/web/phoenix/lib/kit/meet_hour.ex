defmodule Kit.MeetHour do
  @moduledoc """
  Meet Hour API v1.2 client for the kit backend: access token, schedule meeting, join token (getjwt), webinars,
  contacts, recordings, the demo token, and the webhook signature. Plain HTTPS with Req (Kit.HTTP).
  API reference: https://portal.meethour.io/docs/api
  SDK catalogue: https://github.com/v-empower/MeetHour-Web-MobileSDKs
  """
  alias Kit.{Clock, Config, HTTP, MeetHourError}

  # Schedule Meeting options the demo meetings accept.
  @demo_options ~w(ALLOW_GUEST ENABLE_LOBBY WHITE_BOARD LIVEPAD ENABLE_BREAKOUT_ROOMS DISABLE_SCREEN_SHARING_FOR_GUEST MUTE_PARTICIPANTS)

  @doc "Ask for a new access token next time (tests)."
  def forget_token, do: :ets.delete(:kit_cache, :access_token)

  defp send_json(url, body, headers) do
    case HTTP.request(:post, url, json: body, headers: headers) do
      {:ok, status, data} ->
        {status, data}

      {:error, _} ->
        raise MeetHourError,
          message: "Meet Hour could not be reached. Check the internet connection and MEETHOUR_API_BASE.",
          status: 503,
          reason: "unreachable"
    end
  end

  @doc "POST to the Meet Hour API with the account's access token; Meet Hour's own errors become Kit.MeetHourError."
  def post(path, body, auth \\ true) do
    headers = if auth, do: [{"authorization", "Bearer " <> access_token()}], else: []
    {status, data} = send_json("#{Config.api_base()}/#{String.trim_leading(path, "/")}", body, headers)

    if not is_map(data),
      do: raise(MeetHourError, message: "Meet Hour answered HTTP #{status} without JSON", status: 502)

    if status not in 200..299 or data["success"] == false do
      message =
        case data["message"] do
          m when is_binary(m) and m != "" -> m
          _ -> "Meet Hour answered HTTP #{status}"
        end

      raise MeetHourError,
        message: message,
        status: if(status >= 400, do: status, else: 502),
        reason: data["code"],
        body: data
    end

    data
  end

  @doc "OAuth password grant with the account in .env; kept until a minute before it expires."
  def access_token do
    key = {Config.api_base(), Config.client_id(), Config.username()}
    now = System.system_time(:second)

    case :ets.lookup(:kit_cache, :access_token) do
      [{_, ^key, token, expires}] when expires > now ->
        token

      _ ->
        data =
          post(
            "oauth/token",
            %{
              grant_type: "password",
              client_id: Config.client_id(),
              client_secret: Config.client_secret(),
              username: Config.username(),
              password: Config.password(),
              scope: ""
            },
            false
          )

        token = data["access_token"]

        if not is_binary(token) or token == "",
          do: raise(MeetHourError, message: "No access token in the Meet Hour answer", status: 502)

        ttl = if is_integer(data["expires_in"]), do: data["expires_in"], else: 3600
        :ets.insert(:kit_cache, {:access_token, key, token, now + max(1, ttl - 60)})
        token
    end
  end

  @doc "Date parts Meet Hour's schedule API takes, in the kit's time zone."
  def schedule_parts(starts_at_ms, tz) do
    t = Clock.local(starts_at_ms, tz)
    hour12 = if rem(t.hour, 12) == 0, do: 12, else: rem(t.hour, 12)

    %{
      meeting_date: "#{pad(t.day)}-#{pad(t.month)}-#{t.year}",
      meeting_time: "#{pad(hour12)}:#{pad(t.minute)}",
      meeting_meridiem: if(t.hour < 12, do: "AM", else: "PM")
    }
  end

  defp pad(n), do: n |> Integer.to_string() |> String.pad_leading(2, "0")

  @doc """
  Schedule a meeting on the account, with no attendees (nobody is added to the account's contacts). ghost_owner
  (silent observer use cases): a token issued for the owner's own e-mail joins in Ghost mode (not shown to others).
  """
  def schedule_meeting(title, starts_at_ms, duration_min, passcode, options, ghost_owner \\ false) do
    tz = Config.timezone()

    body =
      %{
        meeting_name: title,
        agenda: title,
        passcode: passcode,
        timezone: tz,
        duration_hr: div(duration_min, 60),
        duration_min: rem(duration_min, 60),
        options: if(options in [nil, []], do: ["ALLOW_GUEST"], else: options),
        is_show_portal: 0,
        send_calendar_invite: 0
      }
      |> Map.merge(schedule_parts(starts_at_ms, tz))
      |> then(&if(ghost_owner, do: Map.put(&1, :ghost_owner, 1), else: &1))

    data = post("api/v1.2/meeting/schedulemeeting", body)
    meeting = if is_map(data["data"]), do: data["data"], else: %{}
    %{meeting_id: to_string(meeting["meeting_id"] || ""), passcode: to_string(meeting["passcode"] || passcode)}
  end

  @doc """
  Generate JWT for an app user (no Meet Hour contact needed): the kit's own person id, name and e-mail, and the role
  the kit server decides (moderator for the host, participant for everyone else). The token is requested with the
  meeting owner's access token, which is what lets Meet Hour make an app user a moderator. Also sends the kit's
  Conference UI Settings (ui_config) and, when the kit uses its own, Config Settings (config).
  """
  def join_token(meeting_id, user_id, name, email, host, ui \\ nil, config \\ nil) do
    %{
      meeting_id: meeting_id,
      app_user_id: user_id,
      app_user_name: name,
      app_user_email: email || "",
      is_host: if(host, do: 1, else: 0),
      role: if(host, do: "moderator", else: "participant")
    }
    |> put_present(:ui_config, ui)
    |> put_present(:config, config)
    |> jwt("api/v1.2/getjwt")
  end

  @doc """
  The silent observer's token (Generate JWT): app user "observer" with the meeting owner's own e-mail
  (MEETHOUR_USERNAME) as moderator. On a meeting scheduled with ghost_owner, Meet Hour marks this token GHOST_MODE
  (the observer is not shown); ui_config carries the read-only ghost toolbar.
  """
  def observer_token(meeting_id, name, ui, config \\ nil) do
    %{
      meeting_id: meeting_id,
      app_user_id: "observer",
      app_user_name: name,
      app_user_email: Config.username(),
      is_host: 1,
      role: "moderator",
      ui_config: ui
    }
    |> put_present(:config, config)
    |> jwt("api/v1.2/getjwt")
  end

  defp jwt(body, path), do: to_string(post(path, body)["jwt"] || "")

  defp put_present(body, _key, value) when value in [nil, %{}], do: body
  defp put_present(body, key, value), do: Map.put(body, key, value)

  defp local_datetime(ms, tz), do: Calendar.strftime(Clock.local(ms, tz), "%Y-%m-%d %H:%M")

  def schedule_webinar(title, starts_at_ms, duration_min) do
    tz = Config.timezone()

    data =
      post("api/v1.2/webinar/schedule", %{
        title: title,
        topic: title,
        startAt: local_datetime(starts_at_ms, tz),
        endAt: local_datetime(starts_at_ms + duration_min * 60_000, tz),
        timezone: tz
      })

    meeting = if is_map(data["meeting"]), do: data["meeting"], else: %{}
    %{meeting_id: to_string(data["room"] || meeting["meeting_id"] || ""), passcode: ""}
  end

  def add_registrant(meeting_id, name, email) do
    {first, last} =
      case String.split(name, " ", parts: 2) do
        [first, last] -> {first, last}
        [first] -> {first, ""}
      end

    post("api/v1.2/webinar/registrants/create", %{
      meeting_id: meeting_id,
      first_name: first,
      last_name: last,
      email: email
    })
  end

  def webinar_token(meeting_id, host, name, email, user_id) do
    %{room: meeting_id, role: if(host, do: "moderator", else: "visitor"), name: name}
    |> then(&if(email, do: Map.put(&1, :email, email), else: &1))
    |> Map.put(:user_id, user_id)
    |> jwt("api/v1.2/webinar/token")
  end

  def contacts do
    data = post("api/v1.2/customer/contacts", %{limit: 50, page: 1})

    found = if is_list(data["contacts"]), do: data["contacts"], else: []

    for %{} = c <- found do
      %{
        id: to_string(c["id"] || ""),
        name: [c["first_name"], c["last_name"]] |> Enum.filter(&(&1 not in [nil, ""])) |> Enum.join(" "),
        email: to_string(c["email"] || "")
      }
    end
  end

  def recordings do
    data = post("api/v1.2/customer/videorecordinglist", %{limit: 20, page: 1})

    for {key, found} <- data, String.ends_with?(key, "recordings"), is_list(found), %{} = r <- found do
      %{
        name: to_string(r["recording_name"] || r["name"] || "Recording"),
        date: to_string(r["recording_date"] || ""),
        duration: to_string(r["duration"] || ""),
        meetingId: to_string(r["meeting_id"] || "")
      }
    end
  end

  @doc "Demo mode: a token for a short test meeting from the Meet Hour portal (no keys needed)."
  def demo_token(role, name, meeting_id \\ nil, lobby \\ false, options \\ [], ui \\ nil, config \\ nil) do
    body =
      %{role: role, name: name, lobby: lobby, options: Enum.filter(options || [], &(&1 in @demo_options))}
      |> then(&if(meeting_id, do: Map.put(&1, :meeting_id, meeting_id), else: &1))
      |> then(&if(ui, do: Map.put(&1, :ui_config, ui), else: &1))
      |> then(&if(config, do: Map.put(&1, :config, config), else: &1))

    {status, data} = send_json(Config.demo_url(), body, [])

    if status not in 200..299 or not is_map(data) or data["success"] in [nil, false] do
      has_reason = is_map(data) and Map.has_key?(data, "reason")

      reason =
        if has_reason, do: data["reason"], else: if(status == 404 and data == nil, do: "unavailable", else: "failed")

      # The portal's own reason text when it gives one (demo off, meeting ended); otherwise a plain sentence.
      message =
        case has_reason && data["message"] do
          m when is_binary(m) and m != "" -> m
          _ -> "Demo meetings are not available right now."
        end

      raise MeetHourError,
        message: message,
        status: if(status == 404 and reason == "unknown_meeting", do: 404, else: 503),
        reason: reason,
        body: data
    end

    %{
      meeting_id: to_string(data["meeting_id"] || ""),
      passcode: to_string(data["passcode"] || ""),
      jwt: to_string(data["jwt"] || ""),
      domain: to_string(data["domain"] || ""),
      api_key: if(data["api_key"] == nil, do: nil, else: to_string(data["api_key"])),
      expires_at: to_string(data["expires_at"] || "")
    }
  end

  @doc "Webhook signature: lowercase hex HMAC-SHA256 of the raw body with the signing secret."
  def sign(raw_body, secret), do: :crypto.mac(:hmac, :sha256, secret, raw_body) |> Base.encode16(case: :lower)

  @doc "Compared in constant time; no secret or no signature never matches."
  def verify_signature(raw_body, signature, secret) do
    signature = String.trim(signature || "")

    signature != "" and secret not in [nil, ""] and
      Plug.Crypto.secure_compare(sign(raw_body, secret), String.downcase(signature))
  end

  @doc "This person's own link to the meeting (browser or Meet Hour app): never share it, it carries their token."
  def join_url(domain, meeting_id, passcode, jwt) do
    query = if(passcode in [nil, ""], do: [], else: [pcode: passcode]) ++ [mt: jwt]
    "https://#{domain}/#{URI.encode(meeting_id, &URI.char_unreserved?/1)}?#{URI.encode_query(query)}"
  end
end
