require_relative "boot"

require "rails"
# The parts of Rails the kit uses: Active Record (SQLite), controllers and ERB views, Minitest.
require "active_model/railtie"
require "active_record/railtie"
require "action_controller/railtie"
require "action_view/railtie"
require "rails/test_unit/railtie"

# Require the gems listed in Gemfile, including any gems
# you've limited to :test, :development, or :production.
Bundler.require(*Rails.groups)

require_relative "env_file"

# The kit's settings (contract/kit-api.md › Environment) come from the environment. Without Docker this folder's .env
# and the kit folder's .env one level up (next to docker-compose.yml) are read too, the way docker compose reads them;
# values already set win. Tests set the environment themselves.
unless ENV["RAILS_ENV"] == "test"
  EnvFile.load(File.expand_path("../.env", __dir__))
  kit_folder = File.expand_path("../..", __dir__)
  EnvFile.load(File.join(kit_folder, ".env")) if File.file?(File.join(kit_folder, "docker-compose.yml"))
end

module MeetHourKit
  class Application < Rails::Application
    # Initialize configuration defaults for originally generated Rails version.
    config.load_defaults 8.1

    config.time_zone = "UTC"

    # The pages and the kit API keep no Rails session: the host's sign-in cookie is set by the kit API itself (a hash of
    # the host code, never the code), so nothing is signed with secret_key_base. SECRET_KEY_BASE is used when set.
    config.session_store :disabled
    config.secret_key_base = ENV["SECRET_KEY_BASE"].presence || SecureRandom.hex(64)
    config.middleware.delete Rack::MethodOverride

    # public/ is served at the site root: css/kit.css, the page scripts, the theme photos (public/themes).
    config.public_file_server.enabled = true
    config.public_file_server.headers = { "cache-control" => "public, max-age=3600" }

    # One process's memory: Rails' rate limit on the host sign-in (30 tries a minute per address).
    config.cache_store = :memory_store

    # Any host name: the kit runs on localhost, a LAN address (phones) or its own domain.
    config.hosts.clear

    config.generators.system_tests = nil
  end
end
