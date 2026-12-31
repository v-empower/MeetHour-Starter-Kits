require "test_helper"

# The pages: what each one renders for the page scripts (#kit-data), per flow and use case feature, light and dark.
class PagesTest < KitIntegrationTest
  include ERB::Util

  test "the home page shows the theme and the use case" do
    theme "dental"
    get "/"
    t = KitConfig.theme
    assert_includes html, h(t["texts"]["text1"])
    assert_includes html, "url(/#{t['photo']})"
    assert_includes html, "Demo mode: sample data and a 10-minute test meeting"
    assert_includes html, 'href="/book"'
    assert_includes html, "@media (prefers-color-scheme: dark)"
    assert_includes html, ':root[data-scheme="dark"]'
    assert_match %r{/css/kit\.css\?v=\d+}, html
    assert_match %r{/js/kit\.js\?v=\d+}, html
    refute_includes html, "data-shop"
    refute_includes html, "kit-data"
  end

  test "queue use cases book from the home page too" do
    use_case "support" # queue: /book is the queue
    get "/"
    assert_includes html, 'href="/book"'
  end

  test "the booking page per flow" do
    get "/book"
    assert_includes html, "data-days"
    assert_includes html, "data-slots"
    assert_includes html, "Times in UTC."
    assert_includes html, "/js/book.js"
    assert_equal({ "flow" => "one_to_one", "copy" => KitConfig.use_case["copy"]["book"], "vars" => KitConfig.text_vars, "timezone" => "UTC" }, page_data)
    use_case "classroom"
    get "/book"
    assert_includes html, "data-sessions"
    refute_includes html, "data-days"
    assert_includes html, 'class="layout-2"'
    use_case "support"
    get "/book"
    refute_includes html, "data-sessions"
    refute_includes html, "data-days"
    assert_includes html, "max-width: 560px"
    assert_includes html, 'id="email" name="email" type="email" autocomplete="email">' # not required for the queue
  end

  test "live shopping has a registration page" do
    use_case "live-shopping"
    get "/"
    assert_includes html, '<a href="/book">Register</a>'
    assert_includes html, "data-shop"
    assert_includes html, "/js/shop.js"
    get "/book"
    assert_equal 200, response.status
  end

  test "the waiting room has the demo note and the payment step for paid bookings" do
    get "/visit/b_1/waiting"
    data = page_data
    assert_equal [ "b_1", true ], data.values_at("id", "admit")
    assert data["demoNote"].start_with?("Demo mode")
    assert_nil data["pay"]
    assert_nil data["payments"]
    assert data["copy"]["done"].present?
    use_case "paid-sessions"
    get "/visit/b_1/waiting"
    data = page_data
    assert_equal [ "Pay {amount}", "booking" ], [ data["pay"]["button"], data["payments"]["mode"] ]
    assert_includes data["icons"]["pay"], "feather-credit-card"
  end

  test "the meeting page and its shop" do
    get "/visit/b_1"
    assert_equal "guest", page_data["role"]
    assert_includes html, "/js/visit.js"
    refute_includes html, "data-shop"
    use_case "fundraising"
    get "/visit/b_1"
    assert_includes html, "shop-panel card"
    assert_includes html, 'id="kit-shop"'
    assert html.index("/js/visit.js") < html.index("/js/shop.js")
  end

  test "the host dashboard data" do
    get "/host"
    data = page_data
    assert_equal [ "demo", false, nil, nil ], data.values_at("hint", "live", "planBadge", "observer")
    assert_equal [ "Scheduled on Meet Hour", nil, nil ], data.values_at("scheduledLabel", "shop", "payProvider")
    use_case "live-shopping"
    get "/host"
    data = page_data
    assert_equal "Needs the Meet Hour Webinar plan in live mode", data["planBadge"]
    assert data["shop"]["title"].present?
    assert_equal "test", data["payProvider"]
    use_case "quality-review"
    get "/host"
    assert_equal "Observe silently", page_data["observer"]["button"]
    live
    get "/host"
    assert_equal [ nil, true ], page_data.values_at("hint", "live")
  end

  test "the host session page" do
    get "/host/session/s_1"
    assert_equal({ "id" => "s_1", "role" => "host", "hostLabel" => KitConfig.use_case["hostLabel"], "vars" => KitConfig.text_vars, "copy" => {} }, page_data)
  end

  test "unknown pages get the themed 404 and unknown API routes JSON" do
    get "/nope"
    assert_equal 404, response.status
    assert_includes html, "This page could not be found"
    get_json("/api/kit/nope")
    assert_equal [ 404, { "error" => "not_found", "message" => "No such kit API route." } ], [ response.status, json ]
    post_json("/api/kit/nope")
    assert_equal [ 404, { "error" => "not_found", "message" => "No such kit API route." } ], [ response.status, json ]
    get_json("/api/kit/bookings") # POST only
    assert_equal 404, response.status
    get "/api/kit/health"
    assert_equal "no-store", response.headers["Cache-Control"]
  end

  test "public files and theme photos are served" do
    [ [ "/css/kit.css", "text/css" ], [ "/js/kit.js", "javascript" ], [ "/themes/clinic.jpg", "image/jpeg" ], [ "/favicon.ico", "icon" ] ].each do |path, kind|
      get path
      assert_equal 200, response.status, path
      assert_includes response.headers["Content-Type"], kind, path
    end
  end

  test "my brand shows its name and logo and page data is safe" do
    theme "my-brand"
    env("KIT_BRAND_NAME" => "Acme </script><b>", "KIT_BRAND_LOGO_URL" => "https://cdn.example/logo.png")
    get "/host"
    assert_includes html, '<img src="https://cdn.example/logo.png" alt="">'
    refute_includes html, "<b>"
    assert_includes html, "Acme &lt;/script&gt;&lt;b&gt;"
  end

  test "health and config" do
    assert_equal({ "ok" => true, "mode" => "demo", "theme" => "clinic", "useCase" => "telehealth", "version" => KitConfig.catalog["version"] },
                 get_json("/api/kit/health"))
    c = get_json("/api/kit/config")
    assert_equal [ "http://localhost/themes/clinic.jpg", nil, "demo" ], [ c["theme"]["photoUrl"], c["brand"], c["hostCodeHint"] ]
    assert_equal [ { "domain" => "meethour.io" }, "Clinic", "UTC" ], c.values_at("conference", "appName", "timezone")
    env("KIT_PUBLIC_URL" => "https://kit.example.com/")
    assert_equal "https://kit.example.com/themes/clinic.jpg", get_json("/api/kit/config")["theme"]["photoUrl"]
    theme "my-brand"
    env("KIT_BRAND_NAME" => "Acme", "KIT_BRAND_PRIMARY" => "#1f6feb")
    c = get_json("/api/kit/config")
    assert_equal [ "Acme", "Acme", "#1f6feb" ], [ c["appName"], c["brand"]["name"], c["brand"]["colors"]["primary"] ]
  end

  test "pages answer HTML whatever the Accept header asks for" do
    get "/", headers: { "Accept" => "application/json" }
    assert_equal 200, response.status
    assert_includes response.headers["Content-Type"], "text/html"
    get "/nope", headers: { "Accept" => "application/json" }
    assert_equal 404, response.status
    assert_includes html, "This page could not be found"
  end
end
