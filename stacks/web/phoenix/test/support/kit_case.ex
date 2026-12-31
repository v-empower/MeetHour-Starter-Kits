defmodule KitTest.Case do
  @moduledoc """
  Test setup: an empty store file and a clean kit environment for every test (demo mode, clinic × telehealth from
  kit.config.json), and fake HTTPS (KitTest.FakeHttp): Meet Hour, the demo token service and Stripe answer here,
  nothing leaves the machine. The environment is global, so tests run one at a time (async: false).
  """
  use ExUnit.CaseTemplate

  alias KitTest.FakeHttp

  using do
    quote do
      import KitTest.Case
      import KitTest.FakeHttp, only: [jwt_for: 1, claims: 1, sent: 1]
      alias Kit.{Clock, Config, Store}
      alias KitTest.FakeHttp
    end
  end

  setup tags do
    for {key, _} <- System.get_env(),
        String.starts_with?(key, ["MEETHOUR_", "KIT_", "STRIPE_"]) or key == "HOST_ACCESS_CODE",
        do: System.delete_env(key)

    dir = Path.join(System.tmp_dir!(), "kit-test-#{System.unique_integer([:positive])}")
    File.mkdir_p!(dir)
    System.put_env("KIT_STORE_PATH", Path.join(dir, "kit.json"))
    Kit.MeetHour.forget_token()
    :ets.match_delete(:kit_cache, {{:tries, :_}, :_})
    Process.delete(:kit_cookie)
    FakeHttp.start()

    on_exit(fn ->
      Application.delete_env(:kit, :now_ms)
      File.rm_rf(dir)
    end)

    {:ok, Map.put(tags, :dir, dir)}
  end

  # ---- The kit -------------------------------------------------------------------------------------------------------

  def env(values), do: for({k, v} <- values, do: System.put_env(to_string(k), v))
  def use_case(key), do: env(KIT_USE_CASE: key)
  def theme(key), do: env(KIT_THEME: key)

  @doc "A kit.config.json of this test's own."
  def kit_config(data) do
    path =
      Path.join(Path.dirname(System.get_env("KIT_STORE_PATH")), "kit.config.#{System.unique_integer([:positive])}.json")

    File.write!(path, Jason.encode!(data))
    env(KIT_CONFIG_PATH: path)
  end

  def now(ms), do: Application.put_env(:kit, :now_ms, ms)

  @doc "Live mode with a fake Meet Hour account (every call answers like Meet Hour)."
  def live(host_code \\ "letmein") do
    env(
      MEETHOUR_CLIENT_ID: "cid",
      MEETHOUR_CLIENT_SECRET: "secret",
      MEETHOUR_USERNAME: "owner@example.com",
      MEETHOUR_PASSWORD: "pw",
      MEETHOUR_API_KEY: "key",
      HOST_ACCESS_CODE: host_code
    )

    role_token = fn call ->
      {200,
       %{success: true, jwt: FakeHttp.jwt_for(%{context: %{user: %{moderator: call.json["role"] == "moderator"}}})}}
    end

    FakeHttp.on("POST", "/oauth/token", {200, %{access_token: "at", expires_in: 3600}})

    FakeHttp.on(
      "POST",
      "/meeting/schedulemeeting",
      {200, %{success: true, data: %{meeting_id: "MHR1", passcode: "pw"}}}
    )

    FakeHttp.on("POST", "/getjwt", role_token)
    FakeHttp.on("POST", "/webinar/schedule", {200, %{success: true, room: "WEB1"}})
    FakeHttp.on("POST", "/webinar/registrants/create", {200, %{success: true}})
    FakeHttp.on("POST", "/webinar/token", role_token)

    FakeHttp.on(
      "POST",
      "/customer/contacts",
      {200, %{success: true, contacts: [%{id: 7, first_name: "Ada", last_name: "Lovelace", email: "ada@example.com"}]}}
    )

    FakeHttp.on(
      "POST",
      "/customer/videorecordinglist",
      {200,
       %{
         success: true,
         meeting_recordings: [
           %{recording_name: "Visit", recording_date: "2026-12-30", duration: "00:30:00", meeting_id: "MHR1"}
         ]
       }}
    )

    host_code
  end

  @doc "Stripe Checkout with a test key: sessions are created and read back here (paid: FakeHttp.set(:paid, true))."
  def stripe(paid \\ false) do
    env(STRIPE_SECRET_KEY: "sk_test_kit", STRIPE_WEBHOOK_SECRET: "whsec_kit")
    FakeHttp.set(:paid, paid)

    FakeHttp.on(
      "POST",
      "api.stripe.com/v1/checkout/sessions",
      {200, %{id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1"}}
    )

    FakeHttp.on("GET", "api.stripe.com/v1/checkout/sessions/", fn _ ->
      {200, %{id: "cs_test_1", payment_status: if(FakeHttp.get(:paid), do: "paid", else: "unpaid")}}
    end)
  end

  # ---- Requests ------------------------------------------------------------------------------------------------------

  @doc "A request to the kit; the host cookie is kept between requests like a browser keeps it."
  def request(method, path, body \\ nil, headers \\ []) do
    conn = Phoenix.ConnTest.build_conn()
    conn = if cookie = Process.get(:kit_cookie), do: Plug.Conn.put_req_header(conn, "cookie", cookie), else: conn
    conn = Enum.reduce(headers, conn, fn {k, v}, c -> Plug.Conn.put_req_header(c, String.downcase(to_string(k)), v) end)

    payload =
      case body do
        nil -> nil
        raw when is_binary(raw) -> raw
        data -> Jason.encode!(data)
      end

    conn =
      conn
      |> Plug.Conn.put_req_header("content-type", "application/json")
      |> Phoenix.ConnTest.dispatch(KitWeb.Endpoint, method, path, payload)

    for {"set-cookie", "kit_host=" <> _ = set} <- conn.resp_headers do
      value = set |> String.split(";") |> hd()
      if value == "kit_host=", do: Process.delete(:kit_cookie), else: Process.put(:kit_cookie, value)
    end

    json =
      case Jason.decode(conn.resp_body) do
        {:ok, data} -> data
        _ -> nil
      end

    %{status: conn.status, json: json, html: conn.resp_body, conn: conn}
  end

  def get(path, headers \\ []), do: request(:get, path, nil, headers)
  def post(path, body \\ %{}, headers \\ []), do: request(:post, path, body, headers)

  def html(path), do: get(path).html

  def page_data(html) do
    [_, json] = Regex.run(~r{<script type="application/json" id="kit-data">(.*?)</script>}s, html)
    Jason.decode!(json)
  end

  # ---- Flows ---------------------------------------------------------------------------------------------------------

  def first_free_slot do
    Enum.find_value(1..7, fn d ->
      day = Kit.Clock.iso(Kit.Clock.now_ms() + d * 86_400_000) |> String.slice(0, 10)
      get("/api/kit/slots?date=#{day}").json["slots"] |> Enum.find(& &1["available"]) |> then(&(&1 && &1["startsAt"]))
    end) || raise "no free slot this week"
  end

  @doc "A booking the use case's way (a free slot, the first session with seats, or the queue)."
  def book(extra \\ %{}) do
    flow = Kit.Config.use_case()["flow"]

    body =
      Map.merge(
        %{"name" => "Jordan Reyes", "email" => "jordan@example.com"},
        Map.new(extra, fn {k, v} -> {to_string(k), v} end)
      )

    body = if flow == "one_to_one" and !body["startsAt"], do: Map.put(body, "startsAt", first_free_slot()), else: body

    body =
      if flow in ["group", "webinar"] and !body["sessionId"],
        do:
          Map.put(
            body,
            "sessionId",
            get("/api/kit/sessions").json["sessions"] |> Enum.find(&(&1["seatsLeft"] > 0)) |> Map.get("id")
          ),
        else: body

    r = post("/api/kit/bookings", body)
    if r.status != 201, do: raise("booking failed: #{inspect(r.json)}")
    r.json
  end

  def host_login(code \\ "demo") do
    r = post("/api/kit/host/login", %{code: code})
    if r.status != 200, do: raise("host login failed: #{inspect(r.json)}")
    r
  end

  def token(r), do: [{"x-booking-token", r["guestToken"]}]
end
