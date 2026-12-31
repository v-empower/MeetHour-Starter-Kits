require "test_helper"

# Host sign-in (contract › Host endpoints): the host code, the kit_host cookie (web) and X-Host-Code (mobile).
class HostAuthTest < KitIntegrationTest
  test "a wrong or missing code is refused" do
    [ { "code" => "wrong" }, {}, { "code" => [ "demo" ] } ].each do |body|
      r = post_json("/api/kit/host/login", body)
      assert_equal [ 401, "host_auth" ], [ response.status, r["error"] ], body.inspect
    end
    get_json("/api/kit/host/overview")
    assert_equal 401, response.status
  end

  test "signing in sets an http-only lax cookie with a hash, not the code" do
    r = post_json("/api/kit/host/login", { "code" => "demo" })
    assert_equal [ 200, { "ok" => true } ], [ response.status, r ]
    cookie = Array(response.headers["Set-Cookie"]).join("\n")
    assert cookie.start_with?("kit_host=")
    assert_match(/httponly/i, cookie)
    assert_match(/samesite=lax/i, cookie)
    assert_match(%r{path=/}i, cookie)
    value = cookie.split(";").first.split("=", 2).last
    assert_equal Digest::SHA256.hexdigest("demo:meethour-kit-host"), value
    get_json("/api/kit/host/overview")
    assert_equal 200, response.status
  end

  test "the cookie is secure when the kit runs on https" do
    env("KIT_PUBLIC_URL" => "https://kit.example.com")
    post_json("/api/kit/host/login", { "code" => "demo" })
    assert_match(/;\s*secure/i, Array(response.headers["Set-Cookie"]).join)
  end

  test "mobile apps send the host code header" do
    get_json("/api/kit/host/overview", headers: { "X-Host-Code" => "demo" })
    assert_equal 200, response.status
    get_json("/api/kit/host/overview", headers: { "X-Host-Code" => "nope" })
    assert_equal 401, response.status
  end

  test "signing out clears the cookie" do
    host_login
    post_json("/api/kit/host/logout")
    assert_equal 200, response.status
    get_json("/api/kit/host/overview")
    assert_equal 401, response.status
  end

  test "live mode needs its own host code" do
    live(host_code: "")
    post_json("/api/kit/host/login", { "code" => "demo" })
    assert_equal 401, response.status
    post_json("/api/kit/host/login", { "code" => "" })
    assert_equal 401, response.status
    env("HOST_ACCESS_CODE" => "letmein")
    host_login("letmein")
  end

  test "a cookie-signed change from another site is refused" do
    host_login
    post_json("/api/kit/host/conference/reset", {}, headers: { "Origin" => "https://evil.example" })
    assert_equal 401, response.status
    post_json("/api/kit/host/conference/reset", {}, headers: { "Origin" => "http://localhost" })
    assert_equal 200, response.status
  end

  test "every host route needs the code and unknown ones answer JSON" do
    r = book
    [ [ :get, "/api/kit/host/overview" ], [ :get, "/api/kit/host/contacts" ], [ :get, "/api/kit/host/recordings" ],
      [ :get, "/api/kit/host/conference" ], [ :post, "/api/kit/host/conference" ], [ :post, "/api/kit/host/conference/reset" ],
      [ :post, "/api/kit/host/webhook-test" ], [ :post, "/api/kit/host/sessions" ],
      [ :post, "/api/kit/host/bookings/#{r['booking']['id']}/admit" ],
      [ :post, "/api/kit/host/sessions/#{r['session']['id']}/join" ],
      [ :post, "/api/kit/host/sessions/#{r['session']['id']}/observe" ], [ :get, "/api/kit/host/nope" ] ].each do |method, path|
      res = method == :get ? get_json(path) : post_json(path)
      assert_equal [ 401, "host_auth" ], [ response.status, res["error"] ], path
    end
    host_login
    res = get_json("/api/kit/host/nope")
    assert_equal [ 404, "not_found" ], [ response.status, res["error"] ]
  end

  test "the host dashboard tabs" do
    host_login
    o = get_json("/api/kit/host/overview")
    assert_equal %w[events mode orders upcoming waiting], o.keys.sort
    assert_equal [ "Jordan Reyes", "Priya Nair" ], get_json("/api/kit/host/contacts")["contacts"].map { |c| c["name"] }.first(2)
    assert_equal({ "recordings" => [] }, get_json("/api/kit/host/recordings"))
  end

  test "sign-in tries are limited" do
    30.times { post_json("/api/kit/host/login", { "code" => "wrong" }) }
    r = post_json("/api/kit/host/login", { "code" => "demo" })
    assert_equal [ 429, "too_many" ], [ response.status, r["error"] ]
  end
end
