# The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard,
# with the use case's features: the payment step (paid bookings), the shop (products), Observe silently (quality
# review). Each page gets its texts here (@page, the #kit-data JSON); public/js/*.js does the rest with the kit API.
class PagesController < ApplicationController
  # Every page answers HTML, whatever the Accept header asks for.
  before_action { request.format = :html }

  def home
    u = use_case
    photo = theme["photo"].to_s
    @photo = photo.start_with?("http://", "https://") ? photo : "/#{photo.delete_prefix('/')}"
    @cta = u["flow"] == "queue" || u["pages"].include?("book") ? "/book" : "/host"
    @shop = shop
  end

  def book
    u = use_case
    @copy = u["copy"]["book"]
    @flow = u["flow"]
    @picker = %w[one_to_one group webinar].include?(@flow)
    @heading = KitConfig.fill(@flow == "queue" ? u["copy"]["cta"] : @copy["title"])
    @title = "Book"
    @page = { "flow" => @flow, "copy" => @copy, "vars" => KitConfig.text_vars, "timezone" => KitConfig.timezone }
  end

  def waiting
    u = use_case
    copy = u["copy"]["waiting"].merge("done" => u["copy"]["book"]["done"].to_s, "doneText" => u["copy"]["book"]["doneText"].to_s)
    @title = "Waiting room"
    @page = {
      "id" => params[:id], "admit" => u["admit"] == true, "flow" => u["flow"], "copy" => copy, "vars" => KitConfig.text_vars,
      "timezone" => KitConfig.timezone,
      # Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
      "demoNote" => KitConfig.demo? ? u.dig("copy", "demo", "booked") : nil
    }.merge(pay_page)
  end

  def visit
    @title = "Video call"
    @shop = shop
    @page = { "id" => params[:id], "role" => "guest", "copy" => use_case["copy"]["visit"], "vars" => KitConfig.text_vars,
              "timezone" => KitConfig.timezone }.merge(pay_page)
  end

  def host
    u = use_case
    c = theme["colors"]
    plan = (u["plan"].presence || "developer").to_s
    copy = u["copy"]
    @title = "Host dashboard"
    @page = {
      "title" => KitConfig.fill(copy["host"]["title"]), "flow" => u["flow"], "admit" => u["admit"] == true, "copy" => copy["host"],
      "vars" => KitConfig.text_vars, "timezone" => KitConfig.timezone, "hint" => KitConfig.demo? ? KitConfig.host_code : nil,
      "hostLabel" => u["hostLabel"], "guestLabel" => u["guestLabel"], "session" => u["session"], "live" => !KitConfig.demo?,
      "colors" => { "primary" => c["primary"], "dark" => c["dark"], "accent" => c["accent"] },
      # Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
      "plan" => plan, "planBadge" => plan == "webinar" ? copy.dig("plan", "webinar") : nil,
      "paidBookings" => KitConfig.paid_bookings?, "pay" => copy["pay"],
      "payProvider" => KitConfig.payment ? KitConfig.payment_provider : nil,
      "shop" => KitConfig.products.any? ? copy["shop"] : nil,
      "observer" => u["observer"] == true ? copy["observer"] : nil,
      # Live mode: sessions whose Meet Hour meeting is scheduled say so.
      "scheduledLabel" => copy.dig("demo", "scheduled").presence || "Scheduled on Meet Hour"
    }
  end

  # The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone).
  def host_session
    @title = "Host"
    @page = { "id" => params[:id], "role" => "host", "hostLabel" => use_case["hostLabel"], "vars" => KitConfig.text_vars, "copy" => {} }
  end

  # The host's silent observer view of a session (use cases with observer: true).
  def host_observe
    return not_found unless use_case["observer"] == true
    observer = use_case.dig("copy", "observer") || {}
    @title = observer["title"].presence || "Observing"
    @page = { "id" => params[:id], "role" => "observer", "hostLabel" => use_case["hostLabel"], "vars" => KitConfig.text_vars,
              "copy" => {}, "observer" => observer, "icons" => { "observer" => helpers.icon("eye-off", 20).to_str } }
    render :host_session
  end

  def not_found
    @title = "Not found"
    render :not_found, status: :not_found
  end

  private

  def theme = KitConfig.theme
  def use_case = KitConfig.use_case

  # What the waiting room and the meeting page need for the payment step (paid bookings).
  def pay_page
    return { "pay" => nil, "payments" => nil } unless KitConfig.paid_bookings?
    { "pay" => use_case.dig("copy", "pay") || {}, "payments" => KitConfig.payments, "icons" => { "pay" => helpers.icon("credit-card", 22).to_str } }
  end

  # The shop panel (payment.mode "products": live shopping, fundraising), or nil.
  def shop
    products = KitConfig.products
    u = use_case
    products.empty? ? nil : {
      "products" => products, "copy" => u.dig("copy", "shop") || {}, "pay" => u.dig("copy", "pay") || {},
      "provider" => KitConfig.payment_provider, "vars" => KitConfig.text_vars
    }
  end
end
