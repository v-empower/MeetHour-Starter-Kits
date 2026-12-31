defmodule KitWeb.Api do
  @moduledoc """
  What the kit API controllers share: the JSON body, errors as `{ error, message }`, the address the kit runs on, and
  the host check.

  The host signs in with the host code: POST /api/kit/host/login sets the kit_host cookie (web), or every request
  sends X-Host-Code (mobile). The host cookie needs no CSRF token: it is SameSite=Lax (other sites cannot send it with
  a POST), and a cookie-signed change must also come from the kit's own origin when the browser says where it comes
  from (Origin).
  """
  import Plug.Conn
  require Logger

  alias Kit.{Config, Service}

  @cookie "kit_host"
  def cookie, do: @cookie

  @doc "Runs a controller action; Kit.Error and Kit.MeetHourError become JSON errors (contract › Errors)."
  defmacro __using__(_) do
    quote do
      use KitWeb, :controller
      import KitWeb.Api

      def action(conn, _) do
        apply(__MODULE__, action_name(conn), [conn, conn.params])
      rescue
        e -> KitWeb.Api.error_answer(conn, e, __STACKTRACE__)
      end
    end
  end

  def error_answer(conn, %Kit.Error{} = e, _stack),
    do: json_status(conn, e.status, Map.merge(%{error: e.code, message: e.message}, e.extra))

  def error_answer(conn, %Kit.MeetHourError{} = e, _stack) do
    cond do
      Config.demo?() ->
        json_status(conn, 503, %{error: "demo_unavailable", message: e.message, code: e.reason})

      Kit.MeetHourError.plan_missing?(e) ->
        # Live mode on a plan without the feature: say which Meet Hour plan the use case needs (contract › Plans).
        plan = to_string(Config.use_case()["plan"] || "developer")

        json_status(conn, 402, %{
          error: "plan_required",
          plan: plan,
          message: "This needs the Meet Hour #{String.capitalize(plan)} plan."
        })

      true ->
        # One log line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
        Logger.warning("Meet Hour: #{e.message} (status #{e.status}, code #{inspect(e.reason)})")
        json_status(conn, 502, %{error: "meethour", message: e.message, code: e.reason})
    end
  end

  def error_answer(conn, e, stack) do
    Logger.error(Exception.format(:error, e, stack))
    json_status(conn, 500, %{error: "server", message: "Something went wrong. Please try again."})
  end

  def json_status(conn, status, data), do: conn |> put_status(status) |> Phoenix.Controller.json(data)

  @doc "The JSON body as a map; anything that is not a JSON object counts as %{}."
  def body(conn) do
    case Jason.decode(conn.assigns[:raw_body] || "") do
      {:ok, %{} = data} -> data
      _ -> %{}
    end
  end

  def header(conn, name) do
    case get_req_header(conn, name) do
      [value | _] -> value
      [] -> nil
    end
  end

  defp host_with_port(conn) do
    default = (conn.scheme == :https and conn.port == 443) or (conn.scheme == :http and conn.port == 80)
    if default, do: conn.host, else: "#{conn.host}:#{conn.port}"
  end

  @doc "KIT_PUBLIC_URL, else the address the request came in on (absolute links: the theme photo, Stripe's way back)."
  def origin(conn) do
    if Config.public_url() != "", do: Config.public_url(), else: "#{conn.scheme}://#{host_with_port(conn)}"
  end

  # A browser's Origin (sent with every POST) must be the kit's own address; no Origin = not a browser page.
  defp same_origin?(conn) do
    case header(conn, "origin") do
      nil ->
        true

      sent ->
        allowed = [String.downcase(host_with_port(conn))]
        allowed = if Config.public_url() != "", do: [netloc(Config.public_url()) | allowed], else: allowed
        netloc(sent) in allowed
    end
  end

  defp netloc(url) do
    case URI.parse(url) do
      %URI{host: host, port: port, scheme: scheme} when is_binary(host) ->
        default = (scheme == "https" and port == 443) or (scheme == "http" and port == 80) or port == nil
        String.downcase(if default, do: host, else: "#{host}:#{port}")

      _ ->
        ""
    end
  end

  def host?(conn) do
    cond do
      Service.host_allowed?(header(conn, "x-host-code"), nil) -> true
      Service.host_allowed?(nil, conn.req_cookies[@cookie]) -> conn.method in ["GET", "HEAD"] or same_origin?(conn)
      true -> false
    end
  end

  defmodule RawBody do
    @moduledoc "Keeps the request body (JSON requests and webhooks are small: 1 MB at most) in conn.assigns.raw_body."
    @behaviour Plug

    def init(opts), do: opts

    def call(conn, _) do
      case Plug.Conn.read_body(conn, length: 1_000_000) do
        {:ok, body, conn} ->
          Plug.Conn.assign(conn, :raw_body, body)

        {:more, _, conn} ->
          conn
          |> KitWeb.Api.json_status(413, %{error: "too_large", message: "The request body is too large."})
          |> Plug.Conn.halt()

        {:error, _} ->
          Plug.Conn.assign(conn, :raw_body, "")
      end
    end
  end

  defmodule HostOnly do
    @moduledoc "Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); else 401 host_auth."
    @behaviour Plug

    def init(opts), do: opts

    def call(conn, _) do
      if KitWeb.Api.host?(conn) do
        conn
      else
        conn
        |> KitWeb.Api.json_status(401, %{error: "host_auth", message: "Sign in with the host code."})
        |> Plug.Conn.halt()
      end
    end
  end
end
