defmodule Kit.HTTP do
  @moduledoc """
  The one place the kit sends HTTPS requests (Meet Hour, the demo token service, Stripe, the webhook test), with Req.
  Answers come back as `{:ok, status, json_or_nil}` or `{:error, reason}`; nothing is retried. Tests answer every call
  in-process (config/test.exs › req_options, test/support/fake_http.ex).
  """

  @user_agent "meethour-starter-kit-phoenix/1.1"

  def user_agent, do: @user_agent

  @doc "options: :json (a JSON body), :form (a form-encoded body), :body (raw), :headers."
  def request(method, url, options \\ []) do
    req =
      Req.new(
        method: method,
        url: url,
        headers: [{"accept", "application/json"}, {"user-agent", @user_agent} | Keyword.get(options, :headers, [])],
        retry: false,
        decode_body: false,
        connect_options: [timeout: 8_000],
        receive_timeout: 20_000
      )
      |> Req.merge(Keyword.take(options, [:json, :form, :body]))
      |> Req.merge(Application.get_env(:kit, :req_options, []))

    case Req.request(req) do
      {:ok, %Req.Response{status: status, body: body}} -> {:ok, status, decode(body)}
      {:error, reason} -> {:error, reason}
    end
  end

  defp decode(body) when is_binary(body) do
    case Jason.decode(body) do
      {:ok, data} -> data
      _ -> nil
    end
  end

  defp decode(_), do: nil
end
