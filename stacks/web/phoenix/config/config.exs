import Config

# The kit's own settings (theme, use case, Meet Hour account, Stripe ...) are not here: they come from the environment
# and the kit folder's .env at run time (lib/kit/config.ex), like every other kit stack.
config :kit, KitWeb.Endpoint,
  url: [host: "localhost"],
  adapter: Bandit.PhoenixAdapter,
  render_errors: [formats: [html: KitWeb.ErrorHTML, json: KitWeb.ErrorJSON], layout: false]

config :elixir, :time_zone_database, Tz.TimeZoneDatabase

config :logger, :default_formatter, format: "$time $metadata[$level] $message\n", metadata: [:request_id]

config :phoenix, :json_library, Jason

import_config "#{config_env()}.exs"
