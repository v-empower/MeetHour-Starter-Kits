import Config

config :kit, KitWeb.Endpoint, server: false

# Tests set the environment themselves (no .env files) and answer every HTTPS call in-process (test/support/fake_http.ex).
config :kit, env_files: false, req_options: [plug: {Req.Test, Kit.HTTP}]

config :logger, level: :warning
config :phoenix, :plug_init_mode, :runtime
