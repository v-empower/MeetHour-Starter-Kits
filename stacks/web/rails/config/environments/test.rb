# The test environment is used exclusively to run the kit's test suite (bin/rails test). The test database is wiped
# and recreated between test runs; every test runs in a transaction that is rolled back.
Rails.application.configure do
  config.enable_reloading = false
  config.eager_load = ENV["CI"].present?

  config.consider_all_requests_local = true
  # Errors in controllers become the answers the kit gives (the kit API rescues them itself), not test failures.
  config.action_dispatch.show_exceptions = :rescuable
  config.action_controller.allow_forgery_protection = false

  config.logger = ActiveSupport::Logger.new(nil)
  config.active_support.deprecation = :stderr
end
