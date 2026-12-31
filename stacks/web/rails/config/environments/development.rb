require "active_support/core_ext/integer/time"

Rails.application.configure do
  # Code changes take effect without a restart.
  config.enable_reloading = true
  config.eager_load = false

  # Full error reports.
  config.consider_all_requests_local = true
  config.server_timing = true

  config.logger = ActiveSupport::TaggedLogging.logger($stdout)
  config.log_level = ENV.fetch("RAILS_LOG_LEVEL", "debug")

  config.active_support.deprecation = :log
  # A database without its tables: the page says so (bin/rails db:prepare makes them).
  config.active_record.migration_error = :page_load
  config.active_record.verbose_query_logs = false
end
