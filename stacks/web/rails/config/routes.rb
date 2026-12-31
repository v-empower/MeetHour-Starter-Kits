# The kit's pages and the kit API (contract/kit-api.md 1.1): every path exactly as the contract writes it.
Rails.application.routes.draw do
  scope format: false do
    # ---- Kit API: public ----
    scope "/api/kit", controller: "kit_api" do
      get  "health",               action: :health
      get  "config",               action: :kit_config
      get  "slots",                action: :slots
      get  "sessions",             action: :sessions
      post "bookings",             action: :create_booking
      get  "bookings/:id",         action: :booking
      post "bookings/:id/checkin", action: :checkin
      post "bookings/:id/join",    action: :join
      post "bookings/:id/pay",     action: :pay
      get  "products",             action: :products
      post "orders",               action: :create_order
      get  "orders/:id",           action: :order
    end

    # ---- Kit API: host (host code: the kit_host cookie or X-Host-Code) ----
    scope "/api/kit/host", controller: "host_api" do
      post "login",                action: :login
      post "logout",               action: :logout
      get  "overview",             action: :overview
      post "sessions",             action: :create_session
      post "bookings/:id/admit",   action: :admit
      post "sessions/:id/join",    action: :join
      post "sessions/:id/observe", action: :observe
      get  "contacts",             action: :contacts
      get  "recordings",           action: :recordings
      post "webhook-test",         action: :webhook_test
      get  "conference",           action: :conference
      post "conference",           action: :save_conference
      post "conference/reset",     action: :reset_conference
    end

    # ---- Webhook receivers (signature checked before anything is stored) ----
    post "/api/webhooks/meethour", to: "webhooks#meethour"
    post "/api/webhooks/stripe",   to: "webhooks#stripe"

    # Anything else under /api: JSON, never a page.
    match "/api",       to: "kit_api#not_found", via: :all
    match "/api/*path", to: "kit_api#not_found", via: :all

    # ---- Pages ----
    root to: "pages#home"
    get "/book",                        to: "pages#book"
    get "/visit/:id/waiting",           to: "pages#waiting"
    get "/visit/:id",                   to: "pages#visit"
    get "/host",                        to: "pages#host"
    get "/host/session/:id",            to: "pages#host_session"
    get "/host/session/:id/observe",    to: "pages#host_observe"

    # Unknown pages: the themed 404 (files in public/ are served before routing).
    match "*path", to: "pages#not_found", via: :all
  end
end
