defmodule KitWeb.Endpoint do
  use Phoenix.Endpoint, otp_app: :kit

  # priv/static at the site root: css/kit.css, the page scripts (js/*.js), the theme photos (themes/*.jpg).
  plug Plug.Static, at: "/", from: :kit, gzip: false, only: KitWeb.static_paths()

  plug Plug.RequestId
  plug Plug.Telemetry, event_prefix: [:phoenix, :endpoint]
  plug Plug.Head

  # JSON bodies are read by KitWeb.Api from the raw body (the webhook signatures are over the raw body), so there is no
  # Plug.Parsers here.
  plug KitWeb.Router
end
