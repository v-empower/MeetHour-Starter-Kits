defmodule KitWeb.HostController do
  @moduledoc """
  The host dashboard's endpoints (contract › Host endpoints and Meeting look and behaviour). Every route but login and
  logout needs the host (KitWeb.Api.HostOnly in the router).
  """
  use KitWeb.Api

  alias Kit.{Conference, Config, Service}

  @max_age 12 * 60 * 60

  def login(conn, _) do
    throttle!(conn)
    code = Service.text_of(body(conn)["code"])
    if not Service.host_allowed?(code, nil), do: raise(Kit.Error.new("host_auth", "That host code is not right.", 401))
    # httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on HTTPS
    # (also behind a proxy when KIT_PUBLIC_URL is https).
    secure = conn.scheme == :https or String.starts_with?(Config.public_url(), "https://")

    conn
    |> put_resp_cookie(cookie(), Service.host_cookie_value(),
      max_age: @max_age,
      path: "/",
      secure: secure,
      http_only: true,
      same_site: "Lax"
    )
    |> json(%{ok: true})
  end

  def logout(conn, _) do
    conn |> delete_resp_cookie(cookie(), path: "/", same_site: "Lax") |> json(%{ok: true})
  end

  def overview(conn, _), do: json(conn, Service.overview())
  def create_session(conn, _), do: json_status(conn, 201, Service.create_session(body(conn)))
  def admit(conn, %{"id" => id}), do: json(conn, Service.admit(id))
  def join(conn, %{"id" => id}), do: json(conn, Service.host_join(id, body(conn)["name"]))
  def observe(conn, %{"id" => id}), do: json(conn, Service.host_observe(id, body(conn)["name"]))
  def contacts(conn, _), do: json(conn, Service.host_contacts())
  def recordings(conn, _), do: json(conn, Service.host_recordings())

  def webhook_test(conn, _) do
    # This server's own listening address (127.0.0.1 and its port), never the Host the browser sent: a proxy or
    # Docker's port mapping would point elsewhere.
    port = System.get_env("PORT") || to_string(conn.port)
    json(conn, Service.webhook_test("http://127.0.0.1:#{port}/api/webhooks/meethour"))
  end

  def conference(conn, _) do
    c = Config.catalog()["conference"]

    json(conn, %{
      settings: Conference.settings(),
      toolbar: c["toolbar"],
      configOptions: c["configOptions"],
      mode: Config.mode()
    })
  end

  def save_conference(conn, _), do: json(conn, %{settings: Conference.save_host_choice(body(conn))})
  def reset_conference(conn, _), do: json(conn, %{settings: Conference.reset_host_choice()})

  # Host sign-in tries: 30 a minute per address, like the other kit stacks.
  defp throttle!(conn) do
    key = {:tries, conn.remote_ip}
    now = System.monotonic_time(:millisecond)

    recent =
      case :ets.lookup(:kit_cache, key) do
        [{_, times}] -> Enum.filter(times, &(now - &1 < 60_000))
        [] -> []
      end

    if length(recent) >= 30,
      do: raise(Kit.Error.new("too_many", "Too many tries. Please wait a minute and try again.", 429))

    :ets.insert(:kit_cache, {key, [now | recent]})
  end
end
