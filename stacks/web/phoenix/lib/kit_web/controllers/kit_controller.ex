defmodule KitWeb.KitController do
  @moduledoc "The kit API's public endpoints (contract › Public endpoints). The logic is in Kit.Service."
  use KitWeb.Api

  alias Kit.{Config, Service}

  def health(conn, _) do
    json(conn, %{
      ok: true,
      mode: Config.mode(),
      theme: Config.theme()["key"],
      useCase: Config.use_case()["key"],
      version: Config.catalog()["version"]
    })
  end

  def config(conn, _) do
    theme = Config.theme()
    photo = to_string(theme["photo"] || "")

    photo_url =
      if String.starts_with?(photo, ["http://", "https://"]),
        do: photo,
        else: "#{origin(conn)}/#{String.trim_leading(photo, "/")}"

    json(conn, %{
      mode: Config.mode(),
      appName: Config.app_name(),
      theme: Map.put(theme, "photoUrl", photo_url),
      useCase: Config.use_case(),
      # my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
      brand: if(theme["key"] == "my-brand", do: %{name: theme["name"], logo: theme["logo"], colors: theme["colors"]}),
      conference: %{domain: Config.domain()},
      hostCodeHint: if(Config.demo?(), do: Config.host_code()),
      timezone: Config.timezone(),
      # %{provider: stripe|test, mode: booking|products, price, currency, label}, or null (no payments).
      payments: Config.payments()
    })
  end

  def slots(conn, params), do: json(conn, Service.slots(to_string(params["date"] || "")))
  def sessions(conn, _), do: json(conn, Service.sessions())
  def create_booking(conn, _), do: json_status(conn, 201, Service.create_booking(body(conn)))
  def booking(conn, %{"id" => id}), do: json(conn, Service.get_booking(id, booking_token(conn)))
  def checkin(conn, %{"id" => id}), do: json(conn, Service.checkin(id, booking_token(conn)))
  def join(conn, %{"id" => id}), do: json(conn, Service.join(id, booking_token(conn)))

  def pay(conn, %{"id" => id}),
    do: json(conn, Service.pay(id, booking_token(conn), body(conn)["returnUrl"], origin(conn)))

  def products(conn, _), do: json(conn, Service.products(origin(conn)))
  def create_order(conn, _), do: json_status(conn, 201, Service.create_order(body(conn), origin(conn)))
  def order(conn, %{"id" => id}), do: json(conn, Service.get_order(id, header(conn, "x-order-token")))

  def not_found(conn, _), do: json_status(conn, 404, %{error: "not_found", message: "No such kit API route."})

  defp booking_token(conn) do
    case header(conn, "x-booking-token") do
      value when value not in [nil, ""] -> value
      _ -> conn.query_params["token"]
    end
  end
end
