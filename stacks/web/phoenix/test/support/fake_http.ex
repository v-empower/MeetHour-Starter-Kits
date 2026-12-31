defmodule KitTest.FakeHttp do
  @moduledoc """
  Stands in for every HTTPS call the kit makes (Req with `plug: {Req.Test, Kit.HTTP}`, config/test.exs): routes are
  `{method, part of the URL} → {status, data}` or a function of the call; later routes win. Unknown addresses fail like
  an unreachable server. The portal's demo token service answers like scripts/verify/mock-demo-token.mjs: a meeting
  per demo meeting (kept while valid, shared by host and guests) and a token for the role asked.
  """
  use Agent

  def start do
    {:ok, pid} = Agent.start_link(fn -> %{calls: [], routes: [], meetings: %{}, paid: false} end)
    Process.put(:fake_http, pid)
    Req.Test.stub(Kit.HTTP, &handle(pid, &1))
    on("POST", "starter-kits/demo/token", &demo_service/1)
    pid
  end

  defp pid, do: Process.get(:fake_http)

  def on(method, part, answer), do: Agent.update(pid(), &%{&1 | routes: [{method, part, answer} | &1.routes]})
  def off(part), do: Agent.update(pid(), &%{&1 | routes: Enum.reject(&1.routes, fn {_, p, _} -> p == part end)})
  def calls, do: Agent.get(pid(), &Enum.reverse(&1.calls))
  def set(key, value), do: Agent.update(pid(), &Map.put(&1, key, value))
  def get(key), do: Agent.get(pid(), &Map.get(&1, key))

  @doc "The last call whose URL has this part."
  def sent(part) do
    case calls() |> Enum.filter(&String.contains?(&1.url, part)) |> List.last() do
      nil -> raise ExUnit.AssertionError, message: "nothing sent to #{part}"
      call -> call
    end
  end

  def count(part), do: Enum.count(calls(), &String.contains?(&1.url, part))

  defp handle(pid, conn) do
    {:ok, raw, conn} = Plug.Conn.read_body(conn)
    type = Plug.Conn.get_req_header(conn, "content-type") |> List.first() || ""

    call = %{
      method: conn.method,
      url: "#{conn.scheme}://#{conn.host}#{conn.request_path}",
      json: if(String.contains?(type, "json"), do: Jason.decode!(raw)),
      form: if(String.contains?(type, "form-urlencoded"), do: URI.decode_query(raw)),
      raw: raw,
      headers: Map.new(conn.req_headers)
    }

    routes = Agent.get_and_update(pid, &{&1.routes, %{&1 | calls: [call | &1.calls]}})

    case Enum.find(routes, fn {m, part, _} -> m == call.method and String.contains?(call.url, part) end) do
      nil ->
        Req.Test.transport_error(conn, :econnrefused)

      {_, _, answer} ->
        {status, data} = if is_function(answer), do: answer.(call), else: answer

        if data == nil,
          do: Plug.Conn.send_resp(conn, status, "Not Found"),
          else: conn |> Plug.Conn.put_status(status) |> Req.Test.json(data)
    end
  end

  @doc "A JWT shaped like Meet Hour's (not signed with a real key)."
  def jwt_for(payload) do
    enc = &Base.url_encode64(Jason.encode!(&1), padding: false)
    "#{enc.(%{alg: "HS256", typ: "JWT"})}.#{enc.(payload)}.signature"
  end

  def claims(jwt), do: jwt |> String.split(".") |> Enum.at(1) |> Base.url_decode64!(padding: false) |> Jason.decode!()

  defp demo_service(call) do
    body = call.json || %{}
    mid = body["meeting_id"]
    meetings = get(:meetings)
    now = System.system_time(:millisecond)

    if mid && !(Map.get(meetings, mid, 0) > now) do
      {404, %{success: false, reason: "unknown_meeting", message: "This demo meeting has ended."}}
    else
      room = mid || "KitTest#{Base.encode16(:crypto.strong_rand_bytes(3), case: :lower)}"
      expires = Map.get(meetings, room) || now + 10 * 60_000
      set(:meetings, Map.put(meetings, room, expires))
      moderator = body["role"] == "host"

      token =
        jwt_for(%{context: %{user: %{name: body["name"], moderator: moderator}}, room: room, moderator: moderator})

      {200,
       %{
         success: true,
         meeting_id: room,
         passcode: "",
         jwt: token,
         domain: "meethour.io",
         api_key: nil,
         expires_at: Kit.Clock.iso(expires),
         starts_at: Kit.Clock.now()
       }}
    end
  end
end
