defmodule KitTest.HostAuthTest do
  @moduledoc "Host sign-in (contract › Host endpoints): the host code, the kit_host cookie (web) and X-Host-Code (mobile)."
  use KitTest.Case, async: false

  test "a wrong or missing code is refused" do
    for body <- [%{code: "wrong"}, %{}, %{code: ["demo"]}] do
      r = post("/api/kit/host/login", body)
      assert r.status == 401 and r.json["error"] == "host_auth"
    end

    assert get("/api/kit/host/overview").status == 401
  end

  test "signing in sets an httpOnly, SameSite=Lax cookie with a hash, not the code" do
    r = post("/api/kit/host/login", %{code: "demo"})
    assert r.status == 200 and r.json == %{"ok" => true}
    [cookie] = Plug.Conn.get_resp_header(r.conn, "set-cookie")

    assert String.starts_with?(cookie, "kit_host=") and cookie =~ "HttpOnly" and cookie =~ "SameSite=Lax" and
             cookie =~ "path=/"

    value = cookie |> String.split(";") |> hd() |> String.replace_prefix("kit_host=", "")
    assert value == :crypto.hash(:sha256, "demo:meethour-kit-host") |> Base.encode16(case: :lower)
    refute cookie =~ "secure"
    assert get("/api/kit/host/overview").status == 200
  end

  test "the cookie is secure when the kit runs on https" do
    env(KIT_PUBLIC_URL: "https://kit.example.com")
    [cookie] = Plug.Conn.get_resp_header(post("/api/kit/host/login", %{code: "demo"}).conn, "set-cookie")
    assert cookie =~ "secure"
  end

  test "mobile apps send the host code header" do
    assert get("/api/kit/host/overview", [{"x-host-code", "demo"}]).status == 200
    assert get("/api/kit/host/overview", [{"x-host-code", "nope"}]).status == 401
  end

  test "signing out clears the cookie" do
    host_login()
    assert post("/api/kit/host/logout").status == 200
    assert get("/api/kit/host/overview").status == 401
  end

  test "live mode needs its own host code" do
    live("")
    assert post("/api/kit/host/login", %{code: "demo"}).status == 401
    assert post("/api/kit/host/login", %{code: ""}).status == 401
    env(HOST_ACCESS_CODE: "letmein")
    host_login("letmein")
  end

  test "a cookie-signed change from another site is refused" do
    host_login()
    assert post("/api/kit/host/conference/reset", %{}, [{"origin", "https://evil.example"}]).status == 401
    assert post("/api/kit/host/conference/reset", %{}, [{"origin", "http://www.example.com"}]).status == 200
  end

  test "every host route needs the code and unknown ones answer JSON" do
    r = book()

    for {method, path} <- [
          {:get, "/api/kit/host/overview"},
          {:get, "/api/kit/host/contacts"},
          {:get, "/api/kit/host/recordings"},
          {:get, "/api/kit/host/conference"},
          {:post, "/api/kit/host/conference"},
          {:post, "/api/kit/host/conference/reset"},
          {:post, "/api/kit/host/webhook-test"},
          {:post, "/api/kit/host/sessions"},
          {:post, "/api/kit/host/bookings/#{r["booking"]["id"]}/admit"},
          {:post, "/api/kit/host/sessions/#{r["session"]["id"]}/join"},
          {:post, "/api/kit/host/sessions/#{r["session"]["id"]}/observe"},
          {:get, "/api/kit/host/nope"}
        ] do
      res = request(method, path, %{})
      assert res.status == 401 and res.json["error"] == "host_auth", path
    end

    host_login()
    res = get("/api/kit/host/nope")
    assert res.status == 404 and res.json["error"] == "not_found"
  end

  test "the host dashboard tabs" do
    host_login()
    o = get("/api/kit/host/overview").json
    assert Map.keys(o) |> Enum.sort() == ~w(events mode orders upcoming waiting)

    assert get("/api/kit/host/contacts").json["contacts"] |> Enum.take(2) |> Enum.map(& &1["name"]) == [
             "Jordan Reyes",
             "Priya Nair"
           ]

    assert get("/api/kit/host/recordings").json == %{"recordings" => []}
  end

  test "sign-in tries are limited" do
    for _ <- 1..30, do: post("/api/kit/host/login", %{code: "wrong"})
    r = post("/api/kit/host/login", %{code: "demo"})
    assert r.status == 429 and r.json["error"] == "too_many"
  end
end
