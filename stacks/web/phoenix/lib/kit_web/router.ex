defmodule KitWeb.Router do
  @moduledoc """
  The pages and the kit API (contract/kit-api.md, 1.1) under /api/kit, and the Meet Hour and Stripe webhook receivers.
  """
  use Phoenix.Router, helpers: false
  import Plug.Conn

  pipeline :browser do
    plug :accepts, ["html"]
    plug :fetch_query_params
    plug :put_secure_browser_headers
  end

  pipeline :api do
    plug :fetch_query_params
    plug :fetch_cookies
    plug KitWeb.Api.RawBody
    plug :no_store
  end

  pipeline :host do
    plug KitWeb.Api.HostOnly
  end

  scope "/api", KitWeb do
    pipe_through :api

    get "/kit/health", KitController, :health
    get "/kit/config", KitController, :config
    get "/kit/slots", KitController, :slots
    get "/kit/sessions", KitController, :sessions
    post "/kit/bookings", KitController, :create_booking
    get "/kit/bookings/:id", KitController, :booking
    post "/kit/bookings/:id/checkin", KitController, :checkin
    post "/kit/bookings/:id/join", KitController, :join
    post "/kit/bookings/:id/pay", KitController, :pay
    get "/kit/products", KitController, :products
    post "/kit/orders", KitController, :create_order
    get "/kit/orders/:id", KitController, :order

    post "/kit/host/login", HostController, :login
    post "/kit/host/logout", HostController, :logout

    post "/webhooks/meethour", WebhookController, :meethour
    post "/webhooks/stripe", WebhookController, :stripe

    scope "/kit/host" do
      pipe_through :host

      get "/overview", HostController, :overview
      post "/sessions", HostController, :create_session
      post "/bookings/:id/admit", HostController, :admit
      post "/sessions/:id/join", HostController, :join
      post "/sessions/:id/observe", HostController, :observe
      get "/contacts", HostController, :contacts
      get "/recordings", HostController, :recordings
      post "/webhook-test", HostController, :webhook_test
      get "/conference", HostController, :conference
      post "/conference", HostController, :save_conference
      post "/conference/reset", HostController, :reset_conference
      # Unknown host routes need the host sign-in first, like the known ones.
      match :*, "/*path", KitController, :not_found
    end

    match :*, "/*path", KitController, :not_found
  end

  scope "/", KitWeb do
    pipe_through :browser

    get "/", PageController, :home
    get "/book", PageController, :book
    get "/visit/:id/waiting", PageController, :waiting
    get "/visit/:id", PageController, :visit
    get "/host", PageController, :host
    get "/host/session/:id", PageController, :host_session
    get "/host/session/:id/observe", PageController, :host_observe
    match :*, "/*path", PageController, :not_found
  end

  # The kit API is never cached.
  defp no_store(conn, _), do: put_resp_header(conn, "cache-control", "no-store")
end
