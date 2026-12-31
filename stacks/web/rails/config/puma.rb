# Puma: bin/rails server (development) and the Docker image. Threads answer the page polls and the webhook test (the
# kit posting a signed event to its own receiver) while another request runs.
threads_count = ENV.fetch("RAILS_MAX_THREADS", 5)
threads threads_count, threads_count

# PORT (Docker: 3000); bin/rails server -p sets it too.
port ENV.fetch("PORT", 3000)

# bin/rails restart
plugin :tmp_restart
