import Config

# Listening address: 0.0.0.0:$PORT (4000). The release (Docker) starts the server; `mix phx.server` does in development.
if config_env() != :test do
  config :kit, KitWeb.Endpoint,
    http: [ip: {0, 0, 0, 0}, port: String.to_integer(System.get_env("PORT") || "4000")],
    # Signs nothing the kit relies on (the host cookie is a hash of the host code); Phoenix wants one.
    secret_key_base: System.get_env("SECRET_KEY_BASE") || Base.encode64(:crypto.strong_rand_bytes(48))
end

if config_env() == :prod do
  config :kit, KitWeb.Endpoint, server: true
end
