defmodule KitWeb.PageController do
  @moduledoc """
  The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard,
  with the use case's features: the payment step (paid bookings), the shop (products), Observe silently (quality
  review). Each page gets its texts here (the #kit-data JSON); priv/static/js/*.js does the rest with the kit API.
  """
  use KitWeb, :controller

  alias Kit.{Config, Icons, Theme}

  plug :put_root_layout, html: {KitWeb.Layouts, :root}
  plug :put_layout, false

  defp page(conn, template, assigns, status \\ 200) do
    t = Config.theme()
    u = Config.use_case()

    frame = %{
      title: nil,
      page: nil,
      shop: nil,
      scripts: [],
      app_name: Config.app_name(),
      kit_theme: t,
      logo: if(t["logo"] in [nil, ""], do: nil, else: t["logo"]),
      kit_use_case: u,
      mode: Config.mode(),
      theme_css: Theme.css(t),
      description: t["texts"]["text2"] || t["summary"] || "",
      book_link: "book" in u["pages"] or u["flow"] == "queue",
      book_label: Config.fill(if u["flow"] == "queue", do: u["copy"]["cta"], else: u["copy"]["book"]["title"]),
      year: Date.utc_today().year
    }

    conn |> put_status(status) |> render(template, Map.merge(frame, Map.new(assigns)))
  end

  # What the waiting room and the meeting page need for the payment step (paid bookings).
  defp pay_page do
    if Config.paid_bookings?() do
      %{
        pay: Config.use_case()["copy"]["pay"] || %{},
        payments: Config.payments(),
        icons: %{pay: Icons.svg_string("credit-card", 22)}
      }
    else
      %{pay: nil, payments: nil}
    end
  end

  # The shop panel (payment.mode "products": live shopping, fundraising), or nil.
  defp shop do
    case Config.products() do
      [] ->
        nil

      products ->
        u = Config.use_case()

        %{
          products: products,
          copy: u["copy"]["shop"] || %{},
          pay: u["copy"]["pay"] || %{},
          provider: Config.payment_provider(),
          vars: Config.text_vars()
        }
    end
  end

  def home(conn, _) do
    u = Config.use_case()
    photo = to_string(Config.theme()["photo"] || "")

    page(conn, :home,
      t: Config.theme(),
      u: u,
      shop: shop(),
      photo:
        if(String.starts_with?(photo, ["http://", "https://"]), do: photo, else: "/" <> String.trim_leading(photo, "/")),
      cta: if(u["flow"] == "queue" or "book" in u["pages"], do: "/book", else: "/host")
    )
  end

  def book(conn, _) do
    u = Config.use_case()
    copy = u["copy"]["book"]

    page(conn, :book,
      title: "Book",
      flow: u["flow"],
      copy: copy,
      picker: u["flow"] in ["one_to_one", "group", "webinar"],
      heading: Config.fill(if u["flow"] == "queue", do: u["copy"]["cta"], else: copy["title"]),
      timezone: Config.timezone(),
      scripts: ["js/book.js"],
      page: %{flow: u["flow"], copy: copy, vars: Config.text_vars(), timezone: Config.timezone()}
    )
  end

  def waiting(conn, %{"id" => id}) do
    u = Config.use_case()

    copy =
      Map.merge(u["copy"]["waiting"], %{
        "done" => u["copy"]["book"]["done"] || "",
        "doneText" => u["copy"]["book"]["doneText"] || ""
      })

    # Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
    demo_note = if Config.demo?(), do: get_in(u, ["copy", "demo", "booked"])

    page(conn, :waiting,
      title: "Waiting room",
      scripts: ["js/waiting.js"],
      page:
        Map.merge(
          %{
            id: id,
            admit: u["admit"] == true,
            flow: u["flow"],
            copy: copy,
            vars: Config.text_vars(),
            timezone: Config.timezone(),
            demoNote: demo_note
          },
          pay_page()
        )
    )
  end

  def visit(conn, %{"id" => id}) do
    u = Config.use_case()

    page(conn, :visit,
      title: "Video call",
      shop: shop(),
      scripts: ["js/visit.js"],
      noun: Config.text_vars()["noun"],
      page:
        Map.merge(
          %{id: id, role: "guest", copy: u["copy"]["visit"], vars: Config.text_vars(), timezone: Config.timezone()},
          pay_page()
        )
    )
  end

  def host(conn, _) do
    u = Config.use_case()
    c = Config.theme()["colors"]
    plan = to_string(u["plan"] || "developer")
    copy = u["copy"]

    page(conn, :host,
      title: "Host dashboard",
      scripts: ["js/host.js"],
      page: %{
        title: Config.fill(copy["host"]["title"]),
        flow: u["flow"],
        admit: u["admit"] == true,
        copy: copy["host"],
        vars: Config.text_vars(),
        timezone: Config.timezone(),
        hint: if(Config.demo?(), do: Config.host_code()),
        hostLabel: u["hostLabel"],
        guestLabel: u["guestLabel"],
        session: u["session"],
        live: Config.mode() == "live",
        colors: %{primary: c["primary"], dark: c["dark"], accent: c["accent"]},
        # Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
        plan: plan,
        planBadge: if(plan == "webinar", do: get_in(copy, ["plan", "webinar"])),
        paidBookings: Config.paid_bookings?(),
        pay: copy["pay"],
        payProvider: if(Config.payment(), do: Config.payment_provider()),
        shop: if(Config.products() != [], do: copy["shop"]),
        observer: if(u["observer"] == true, do: copy["observer"]),
        # Live mode: sessions whose Meet Hour meeting is scheduled say so.
        scheduledLabel: get_in(copy, ["demo", "scheduled"]) || "Scheduled on Meet Hour"
      }
    )
  end

  def host_session(conn, %{"id" => id}) do
    u = Config.use_case()

    page(conn, :host_session,
      title: "Host",
      scripts: ["js/visit.js"],
      page: %{id: id, role: "host", hostLabel: u["hostLabel"], vars: Config.text_vars(), copy: %{}}
    )
  end

  @doc "The host's silent observer view of a session (use cases with observer: true)."
  def host_observe(conn, %{"id" => id} = params) do
    u = Config.use_case()

    if u["observer"] == true do
      observer = u["copy"]["observer"] || %{}

      page(conn, :host_session,
        title: observer["title"] || "Observing",
        scripts: ["js/visit.js"],
        page: %{
          id: id,
          role: "observer",
          hostLabel: u["hostLabel"],
          vars: Config.text_vars(),
          copy: %{},
          observer: observer,
          icons: %{observer: Icons.svg_string("eye-off", 20)}
        }
      )
    else
      not_found(conn, params)
    end
  end

  def not_found(conn, _), do: page(conn, :not_found, [title: "Not found"], 404)
end
