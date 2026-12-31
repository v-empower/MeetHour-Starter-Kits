import Config

config :kit, KitWeb.Endpoint,
  check_origin: false,
  code_reloader: false,
  debug_errors: false

config :phoenix, :stacktrace_depth, 20
config :phoenix, :plug_init_mode, :runtime
