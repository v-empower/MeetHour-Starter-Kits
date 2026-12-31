defmodule KitTest.PagesTest do
  @moduledoc "The pages: what each one renders for the page scripts (#kit-data), per flow and use case feature, light and dark."
  use KitTest.Case, async: false

  defp esc(text), do: text |> Phoenix.HTML.html_escape() |> Phoenix.HTML.safe_to_string()

  test "the home page shows the theme and the use case" do
    theme("dental")
    html = html("/")
    t = Config.theme()
    assert html =~ esc(t["texts"]["text1"]) and html =~ "url(/#{t["photo"]})"
    assert html =~ "Demo mode: sample data and a 10-minute test meeting" and html =~ ~s(href="/book")
    assert html =~ "@media (prefers-color-scheme: dark)" and html =~ ~s(:root[data-scheme="dark"])
    assert html =~ ~r{/css/kit\.css\?v=\d+} and html =~ ~r{/js/kit\.js\?v=\d+}
    refute html =~ "data-shop" or html =~ "kit-data"
  end

  test "queue use cases book from the home page too" do
    use_case("support")
    assert html("/") =~ ~s(href="/book")
  end

  test "the booking page per flow" do
    html = html("/book")
    assert html =~ "data-days" and html =~ "data-slots" and html =~ "Times in UTC." and html =~ "/js/book.js"

    assert page_data(html) == %{
             "flow" => "one_to_one",
             "copy" => Config.use_case()["copy"]["book"],
             "vars" => Config.text_vars(),
             "timezone" => "UTC"
           }

    use_case("classroom")
    html = html("/book")
    assert html =~ "data-sessions" and html =~ ~s(class="layout-2")
    refute html =~ "data-days"
    use_case("support")
    html = html("/book")
    refute html =~ "data-sessions" or html =~ "data-days"
    assert html =~ "max-width: 560px"
    # The e-mail is not required for the queue.
    assert html =~ ~r/id="email" name="email" type="email" autocomplete="email"\s*\/?>/
  end

  test "live shopping has a registration page" do
    use_case("live-shopping")
    html = html("/")
    assert html =~ ~s(<a href="/book">Register</a>) and html =~ "data-shop" and html =~ "/js/shop.js"
    assert get("/book").status == 200
  end

  test "the waiting room has the demo note and the payment step for paid bookings" do
    data = page_data(html("/visit/b_1/waiting"))
    assert data["id"] == "b_1" and data["admit"] == true and String.starts_with?(data["demoNote"], "Demo mode")
    assert data["pay"] == nil and data["payments"] == nil and data["copy"]["done"]
    use_case("paid-sessions")
    data = page_data(html("/visit/b_1/waiting"))

    assert data["pay"]["button"] == "Pay {amount}" and data["payments"]["mode"] == "booking" and
             data["icons"]["pay"] =~ "feather-credit-card"
  end

  test "the meeting page and its shop" do
    html = html("/visit/b_1")
    assert page_data(html)["role"] == "guest" and html =~ "/js/visit.js"
    refute html =~ "data-shop"
    use_case("fundraising")
    html = html("/visit/b_1")
    assert html =~ "shop-panel card" and html =~ ~s(id="kit-shop")
  end

  test "the host dashboard data" do
    data = page_data(html("/host"))
    assert data["hint"] == "demo" and data["live"] == false and data["planBadge"] == nil and data["observer"] == nil
    assert data["scheduledLabel"] == "Scheduled on Meet Hour" and data["shop"] == nil and data["payProvider"] == nil
    use_case("live-shopping")
    data = page_data(html("/host"))

    assert data["planBadge"] == "Needs the Meet Hour Webinar plan in live mode" and data["payProvider"] == "test" and
             data["shop"]["title"] == "Shop"

    use_case("quality-review")
    assert page_data(html("/host"))["observer"]["button"] == "Observe silently"
    live()
    data = page_data(html("/host"))
    assert data["hint"] == nil and data["live"] == true
  end

  test "the host session page" do
    assert page_data(html("/host/session/s_1")) == %{
             "id" => "s_1",
             "role" => "host",
             "hostLabel" => Config.use_case()["hostLabel"],
             "vars" => Config.text_vars(),
             "copy" => %{}
           }
  end

  test "unknown pages get the themed 404 and unknown API routes JSON" do
    r = get("/nope")
    assert r.status == 404 and r.html =~ "This page could not be found"

    for method <- [:get, :post] do
      r = request(method, "/api/kit/nope")
      assert r.status == 404 and r.json == %{"error" => "not_found", "message" => "No such kit API route."}
    end

    # POST only
    assert get("/api/kit/bookings").status == 404
    assert Plug.Conn.get_resp_header(get("/api/kit/health").conn, "cache-control") == ["no-store"]
  end

  test "public files and theme photos are served" do
    for {path, kind} <- [
          {"/css/kit.css", "text/css"},
          {"/js/kit.js", "javascript"},
          {"/themes/clinic.jpg", "image/jpeg"},
          {"/favicon.ico", "icon"}
        ] do
      r = get(path)
      assert r.status == 200, path
      assert Plug.Conn.get_resp_header(r.conn, "content-type") |> hd() =~ kind, path
    end
  end

  test "My brand shows its name and logo, and page data is safe" do
    theme("my-brand")
    env(KIT_BRAND_NAME: "Acme </script><b>", KIT_BRAND_LOGO_URL: "https://cdn.example/logo.png")
    html = html("/host")
    assert html =~ ~s(<img src="https://cdn.example/logo.png" alt="">)
    refute html =~ "<b>"
    assert html =~ "Acme &lt;/script&gt;&lt;b&gt;"
  end

  test "health and config" do
    assert get("/api/kit/health").json ==
             %{
               "ok" => true,
               "mode" => "demo",
               "theme" => "clinic",
               "useCase" => "telehealth",
               "version" => Config.catalog()["version"]
             }

    c = get("/api/kit/config").json

    assert c["theme"]["photoUrl"] == "http://www.example.com/themes/clinic.jpg" and c["brand"] == nil and
             c["hostCodeHint"] == "demo"

    assert c["conference"] == %{"domain" => "meethour.io"} and c["appName"] == "Clinic" and c["timezone"] == "UTC"
    env(KIT_PUBLIC_URL: "https://kit.example.com/")
    assert get("/api/kit/config").json["theme"]["photoUrl"] == "https://kit.example.com/themes/clinic.jpg"
    theme("my-brand")
    env(KIT_BRAND_NAME: "Acme", KIT_BRAND_PRIMARY: "#1f6feb")
    c = get("/api/kit/config").json
    assert c["appName"] == "Acme" and c["brand"]["name"] == "Acme" and c["brand"]["colors"]["primary"] == "#1f6feb"
  end
end
