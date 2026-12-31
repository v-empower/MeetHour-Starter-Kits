# Test setup: a clean kit environment for every test (demo mode, clinic × telehealth from kit.config.json), every test
# in a rolled-back transaction, and fake HTTP: Meet Hour, the demo token service and Stripe answer here (KitHttp.adapter),
# nothing leaves the machine.
ENV["RAILS_ENV"] ||= "test"
require_relative "../config/environment"
require "rails/test_help"
require "base64"

# Stands in for the network. Routes: (method, part of the URL) → [status, data] or a block (call) → [status, data].
class FakeHttp
  Call = Struct.new(:method, :url, :headers, :raw, keyword_init: true) do
    def json = JSON.parse(raw.to_s)
    def form = URI.decode_www_form(raw.to_s).to_h
  end

  attr_reader :calls, :routes
  attr_accessor :demo

  def initialize
    @calls = []
    @routes = []
  end

  # Later routes win.
  def on(method, part, answer = nil, &block)
    routes.unshift([ method.to_s.upcase, part, block || answer ])
  end

  def call(method, url, headers, raw)
    call = Call.new(method: method, url: url, headers: headers, raw: raw)
    calls << call
    _, part, answer = routes.find { |m, p, _| m == method && url.include?(p) }
    raise KitHttp::Unreachable, "No fake for #{method} #{url}" unless part
    status, data = answer.respond_to?(:call) ? answer.call(call) : answer
    [ status, data.nil? ? "" : JSON.generate(data) ]
  end

  # The last call whose URL has this part.
  def sent(part)
    found = calls.select { |c| c.url.include?(part) }
    raise "nothing sent to #{part}" if found.empty?
    found.last
  end

  def count(part) = calls.count { |c| c.url.include?(part) }
end

# The portal's demo token endpoint, as scripts/verify/mock-demo-token.mjs answers: a meeting per demo meeting (kept
# while valid, shared by host and guests) and a token for the role asked (host → moderator, guest → participant).
class DemoService
  attr_reader :meetings

  def initialize
    @meetings = {}
  end

  def call(call)
    body = call.json
    mid = body["meeting_id"]
    if mid && !(meetings[mid] && meetings[mid] > KitTime.now)
      return [ 404, { "success" => false, "reason" => "unknown_meeting", "message" => "This demo meeting has ended." } ]
    end
    room = mid || "KitTest#{SecureRandom.hex(3)}"
    meetings[room] ||= KitTime.now + 10.minutes
    moderator = body["role"] == "host"
    token = KitTestHelpers.jwt_for({ "context" => { "user" => { "name" => body["name"], "moderator" => moderator } }, "room" => room, "moderator" => moderator })
    [ 200, { "success" => true, "meeting_id" => room, "passcode" => "", "jwt" => token, "domain" => "meethour.io", "api_key" => nil,
             "expires_at" => KitTime.iso(meetings[room]), "starts_at" => KitTime.iso(KitTime.now) } ]
  end
end

module KitTestHelpers
  ENV_PREFIXES = %w[MEETHOUR_ KIT_ STRIPE_].freeze
  FIXTURES = Rails.root.join("test", "fixtures")

  # A JWT shaped like Meet Hour's (not signed with a real key).
  def self.jwt_for(payload)
    enc = ->(o) { Base64.urlsafe_encode64(JSON.generate(o), padding: false) }
    "#{enc.({ 'alg' => 'HS256', 'typ' => 'JWT' })}.#{enc.(payload)}.signature"
  end

  def claims(jwt) = JSON.parse(Base64.urlsafe_decode64(jwt.split(".")[1]))
  def jwt_for(payload) = KitTestHelpers.jwt_for(payload)

  attr_reader :http

  def setup_kit
    @saved_env = ENV.to_h
    ENV.keys.each { |k| ENV.delete(k) if k.start_with?(*ENV_PREFIXES) || k == "HOST_ACCESS_CODE" }
    @http = FakeHttp.new
    http.demo = DemoService.new
    http.on("POST", "starter-kits/demo/token") { |c| http.demo.call(c) }
    KitHttp.adapter = http
    MeetHour.forget_token
    Rails.cache.clear
  end

  def teardown_kit
    KitHttp.adapter = nil
    KitConfig.config_path = nil
    ENV.replace(@saved_env)
  end

  # ---- Switching the kit -----------------------------------------------------------------------------------------

  def use_case(key) = ENV["KIT_USE_CASE"] = key
  def theme(key) = ENV["KIT_THEME"] = key
  def env(values) = values.each { |k, v| ENV[k.to_s] = v }

  # A kit.config.json of this test's own.
  def kit_config(data)
    file = Rails.root.join("tmp", "kit.config.test-#{Process.pid}.json")
    FileUtils.mkdir_p(file.dirname)
    File.write(file, JSON.generate(data))
    KitConfig.config_path = file
  end

  # Live mode with a fake Meet Hour account (every call answers like Meet Hour).
  def live(host_code: "letmein")
    env("MEETHOUR_CLIENT_ID" => "cid", "MEETHOUR_CLIENT_SECRET" => "secret", "MEETHOUR_USERNAME" => "owner@example.com",
        "MEETHOUR_PASSWORD" => "pw", "MEETHOUR_API_KEY" => "key", "HOST_ACCESS_CODE" => host_code)
    role_token = ->(c) { [ 200, { "success" => true, "jwt" => jwt_for({ "context" => { "user" => { "moderator" => c.json["role"] == "moderator" } } }) } ] }
    http.on("POST", "/oauth/token", [ 200, { "access_token" => "at", "expires_in" => 3600 } ])
    http.on("POST", "/meeting/schedulemeeting", [ 200, { "success" => true, "data" => { "meeting_id" => "MHR1", "passcode" => "pw" } } ])
    http.on("POST", "/getjwt", &role_token)
    http.on("POST", "/webinar/schedule", [ 200, { "success" => true, "room" => "WEB1" } ])
    http.on("POST", "/webinar/registrants/create", [ 200, { "success" => true } ])
    http.on("POST", "/webinar/token", &role_token)
    http.on("POST", "/customer/contacts", [ 200, { "success" => true, "contacts" => [ { "id" => 7, "first_name" => "Ada", "last_name" => "Lovelace", "email" => "ada@example.com" } ] } ])
    http.on("POST", "/customer/videorecordinglist", [ 200, { "success" => true, "meeting_recordings" => [
      { "recording_name" => "Visit", "recording_date" => "2026-12-30", "duration" => "00:30:00", "meeting_id" => "MHR1" } ] } ])
    host_code
  end

  # Stripe Checkout with a test key: sessions are created and read back here.
  def stripe(paid: false)
    env("STRIPE_SECRET_KEY" => "sk_test_kit", "STRIPE_WEBHOOK_SECRET" => "whsec_kit")
    @stripe_paid = paid
    http.on("POST", "api.stripe.com/v1/checkout/sessions", [ 200, { "id" => "cs_test_1", "url" => "https://checkout.stripe.com/c/pay/cs_test_1" } ])
    http.on("GET", "api.stripe.com/v1/checkout/sessions/") { [ 200, { "id" => "cs_test_1", "payment_status" => @stripe_paid ? "paid" : "unpaid" } ] }
  end

  def stripe_paid! = @stripe_paid = true
end

# Requests against the kit (pages and kit API), as a browser on http://localhost would send them.
class KitIntegrationTest < ActionDispatch::IntegrationTest
  include KitTestHelpers

  setup do
    setup_kit
    host! "localhost"
  end

  teardown { teardown_kit }

  def json = JSON.parse(response.body)

  def get_json(path, headers: {})
    get path, headers: { "Accept" => "application/json" }.merge(headers)
    json
  end

  def post_json(path, body = {}, headers: {})
    post path, params: JSON.generate(body), headers: { "Content-Type" => "application/json", "Accept" => "application/json" }.merge(headers)
    response.body.present? ? json : nil
  end

  def first_free_slot
    (1..7).each do |d|
      day = KitTime.iso(KitTime.now + d.days)[0, 10]
      found = get_json("/api/kit/slots?date=#{day}")["slots"].find { |s| s["available"] }
      return found["startsAt"] if found
    end
    flunk "no free slot this week"
  end

  # A booking the use case's way (a free slot, the first session with seats, or the queue).
  def book(extra = {})
    flow = KitConfig.use_case["flow"]
    body = { "name" => "Jordan Reyes", "email" => "jordan@example.com" }.merge(extra)
    body["startsAt"] = first_free_slot if flow == "one_to_one" && !body.key?("startsAt")
    if %w[group webinar].include?(flow) && !body.key?("sessionId")
      body["sessionId"] = get_json("/api/kit/sessions")["sessions"].find { |s| s["seatsLeft"] > 0 }["id"]
    end
    result = post_json("/api/kit/bookings", body)
    assert_equal 201, response.status, result.inspect
    result
  end

  def host_login(code = "demo")
    post_json("/api/kit/host/login", { "code" => code })
    assert_equal 200, response.status, response.body
  end

  def token(result) = { "X-Booking-Token" => result["guestToken"] }

  # The #kit-data JSON a page gives its script.
  def page_data(html = response.body)
    JSON.parse(html[%r{<script type="application/json" id="kit-data">(.*?)</script>}m, 1])
  end

  def html = response.body
end

# Plain Ruby checks (theme maths, the .env reader, the clients) with the same clean environment.
class KitUnitTest < ActiveSupport::TestCase
  include KitTestHelpers

  setup { setup_kit }
  teardown { teardown_kit }
end
