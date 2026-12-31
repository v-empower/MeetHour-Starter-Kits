defmodule Kit.Config do
  @moduledoc """
  Kit configuration: which theme and use case this app is (kit.config.json, overridable with KIT_THEME /
  KIT_USE_CASE), read from kit/catalog.json (the 22 Meet Hour dashboard themes and the use cases with their texts),
  and the kit's environment (contract/kit-api.md › Environment), read from the process environment when it is used.
  Empty values fall back to the defaults here.

  The files live in the stack folder (web/ in a kit): KIT_ROOT, else the folder the app runs in.
  """

  @hex6 ~r/^#[0-9a-f]{6}$/i
  @currency ~r/^[A-Z]{3}$/

  def root, do: System.get_env("KIT_ROOT") || File.cwd!()
  def catalog_path, do: Path.join([root(), "kit", "catalog.json"])
  def config_path, do: System.get_env("KIT_CONFIG_PATH") || Path.join(root(), "kit.config.json")

  # ---- Files (read again only when they change) ----------------------------------------------------------------------

  defp read_json(path, required) do
    case File.stat(path, time: :posix) do
      {:ok, %{mtime: mtime, size: size}} ->
        key = {:kit_json, path}

        case :persistent_term.get(key, nil) do
          {{^mtime, ^size}, data} ->
            data

          _ ->
            data = path |> File.read!() |> Jason.decode!()
            :persistent_term.put(key, {{mtime, size}, data})
            data
        end

      {:error, _} when required ->
        raise "The theme catalog is missing (#{path}). Kits come with it; in the starter kits repository run: " <>
                "node scripts/create-kit.mjs --in-place"

      {:error, _} ->
        %{}
    end
  end

  def catalog, do: read_json(catalog_path(), true)

  @doc "kit.config.json: theme, useCase, appName, brand (my-brand kits), conference (Studio choices), products."
  def kit_config do
    case read_json(config_path(), false) do
      %{} = data -> data
      _ -> %{}
    end
  end

  def env(name), do: String.trim(System.get_env(name) || "")

  defp obj(%{} = value), do: value
  defp obj(_), do: %{}

  defp present(""), do: nil
  defp present(value), do: value

  # ---- Theme and use case --------------------------------------------------------------------------------------------

  def find_theme(key), do: Enum.find(catalog()["themes"], &(&1["key"] == key))

  @doc "The theme: the customer's own brand (\"my-brand\" kits) or one of the 22 dashboard themes."
  def theme do
    key = present(env("KIT_THEME")) || kit_config()["theme"] || "clinic"

    if key == "my-brand" do
      brand_theme(find_theme("corporate") || hd(catalog()["themes"]))
    else
      find_theme(key) || find_theme("clinic")
    end
  end

  defp hex(value) do
    v = String.trim(value || "")
    if Regex.match?(@hex6, v), do: String.downcase(v)
  end

  # "My brand": .env (KIT_BRAND_NAME, KIT_BRAND_PRIMARY, KIT_BRAND_ACCENT, KIT_BRAND_LOGO_URL, written by the Studio
  # download) over kit.config.json "brand" over the corporate theme (texts, photo, icons). A KIT_BRAND_PRIMARY sets all
  # the colours: primary_hover is the same colour and dark is it 55% of the way to black.
  defp brand_theme(base) do
    brand = obj(kit_config()["brand"])
    brand_colors = obj(brand["colors"])
    env_primary = hex(env("KIT_BRAND_PRIMARY"))
    primary = env_primary || brand_colors["primary"] || base["colors"]["primary"]
    accent = hex(env("KIT_BRAND_ACCENT")) || brand_colors["accent"] || base["colors"]["accent"]

    colors =
      if env_primary do
        %{
          "primary" => primary,
          "primary_hover" => primary,
          "dark" => mix_dark(primary),
          "accent" => accent,
          "on_primary" => "#ffffff"
        }
      else
        base["colors"] |> Map.merge(brand_colors) |> Map.put("accent", accent)
      end

    env_logo = env("KIT_BRAND_LOGO_URL")
    logo = if String.starts_with?(env_logo, "https://"), do: env_logo, else: brand["logo"]

    base
    |> Map.merge(brand)
    |> Map.merge(%{
      "key" => "my-brand",
      "name" => present(env("KIT_BRAND_NAME")) || brand["name"] || base["name"],
      "colors" => colors,
      "logo" => logo,
      "texts" => Map.merge(base["texts"], strip_empty(obj(brand["texts"])))
    })
  end

  @doc "A colour 55% of the way to black (the brand's dark shade for footers and bands)."
  def mix_dark("#" <> hex) do
    <<r::8, g::8, b::8>> = Base.decode16!(String.slice(hex, 0, 6), case: :mixed)

    "#" <>
      Enum.map_join(
        [r, g, b],
        &(trunc(&1 * 0.45 + 0.5) |> Integer.to_string(16) |> String.pad_leading(2, "0") |> String.downcase())
      )
  end

  defp strip_empty(values) do
    for {k, v} <- values, v not in ["", nil, [], %{}], into: %{}, do: {k, v}
  end

  def use_case do
    cases = catalog()["useCases"]
    key = present(env("KIT_USE_CASE")) || kit_config()["useCase"] || theme()["defaultUseCase"] || "telehealth"
    cases[key] || cases["telehealth"]
  end

  def app_name do
    config = kit_config()
    mine = (present(env("KIT_THEME")) || config["theme"]) == "my-brand"
    brand_name = if mine, do: present(env("KIT_BRAND_NAME")) || obj(config["brand"])["name"]
    to_string(present(env("KIT_APP_NAME")) || config["appName"] || brand_name || theme()["name"])
  end

  @doc "The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}."
  def text_vars do
    u = use_case()

    %{
      "noun" => u["session"]["noun"],
      "nounPlural" => u["session"]["nounPlural"],
      "host" => String.downcase(u["hostLabel"]),
      "guest" => String.downcase(u["guestLabel"])
    }
  end

  @doc "Fill {noun}, {host}, {guest} ... in a text and start it with a capital letter."
  def fill(text, extra \\ %{}) do
    values = Map.merge(text_vars(), extra)

    out =
      Regex.replace(~r/\{(\w+)\}/, to_string(text || ""), fn whole, name ->
        if Map.has_key?(values, name), do: to_string(values[name]), else: whole
      end)

    {first, rest} = String.split_at(out, 1)
    String.upcase(first) <> rest
  end

  @doc "Which session kind the use case's flow books."
  def session_kind do
    Map.get(
      %{"one_to_one" => "slot", "queue" => "queue", "group" => "group", "webinar" => "webinar"},
      use_case()["flow"],
      "slot"
    )
  end

  # ---- Environment ---------------------------------------------------------------------------------------------------

  @doc "live when the four Meet Hour account values are set, else demo."
  def mode do
    keys = ~w(MEETHOUR_CLIENT_ID MEETHOUR_CLIENT_SECRET MEETHOUR_USERNAME MEETHOUR_PASSWORD)
    if Enum.all?(keys, &(env(&1) != "")), do: "live", else: "demo"
  end

  def demo?, do: mode() == "demo"

  def client_id, do: env("MEETHOUR_CLIENT_ID")
  def client_secret, do: env("MEETHOUR_CLIENT_SECRET")
  def username, do: env("MEETHOUR_USERNAME")
  def password, do: env("MEETHOUR_PASSWORD")
  def api_key, do: env("MEETHOUR_API_KEY")
  def webhook_secret, do: present(env("MEETHOUR_WEBHOOK_SECRET")) || if(demo?(), do: "demo-secret", else: "")
  def api_base, do: String.trim_trailing(present(env("MEETHOUR_API_BASE")) || "https://api.meethour.io", "/")
  def domain, do: present(env("MEETHOUR_CONFERENCE_DOMAIN")) || "meethour.io"
  def sdk_release, do: present(env("MEETHOUR_SDK_RELEASE")) || "v2.4.6"

  def demo_url,
    do: present(env("MEETHOUR_DEMO_TOKEN_URL")) || "https://api.meethour.io/api/v1.2/starter-kits/demo/token"

  @doc "The host code (HOST_ACCESS_CODE); \"demo\" in demo mode when empty; required in live mode."
  def host_code, do: present(env("HOST_ACCESS_CODE")) || if(demo?(), do: "demo", else: "")

  def timezone do
    tz = present(env("KIT_TIMEZONE")) || "UTC"
    if Kit.Clock.zone?(tz), do: tz, else: "UTC"
  end

  def join_early_minutes do
    case Float.parse(present(env("KIT_JOIN_EARLY_MINUTES")) || "10") do
      {n, _} -> trunc(n)
      :error -> 10
    end
  end

  @doc "KIT_PUBLIC_URL without the trailing slash, or \"\" when not set."
  def public_url, do: String.trim_trailing(env("KIT_PUBLIC_URL"), "/")

  # ---- Payments (contract › Use case features › Payments) -----------------------------------------------------------

  def stripe_secret, do: env("STRIPE_SECRET_KEY")
  def stripe_webhook_secret, do: env("STRIPE_WEBHOOK_SECRET")

  @doc "stripe with STRIPE_SECRET_KEY, else test (the Pay button marks it paid, nothing is charged)."
  def payment_provider, do: if(stripe_secret() != "", do: "stripe", else: "test")

  @doc "The use case's payment with the .env overrides (%{mode, price, currency, label}), or nil when it takes none."
  def payment do
    case use_case()["payment"] do
      %{"mode" => "products"} ->
        first = List.first(products()) || %{}
        %{"mode" => "products", "price" => nil, "currency" => first["currency"], "label" => nil}

      %{"mode" => "booking"} = p ->
        currency = String.upcase(env("KIT_CURRENCY"))

        own_price = env("KIT_PRICE")

        price =
          if Regex.match?(~r/^[0-9]+$/, own_price) and String.to_integer(own_price) > 0,
            do: String.to_integer(own_price),
            else: max(0, to_int(p["price"]))

        %{
          "mode" => "booking",
          "price" => price,
          "currency" =>
            if(Regex.match?(@currency, currency), do: currency, else: String.upcase(to_string(p["currency"] || "USD"))),
          "label" => to_string(p["label"] || "Booking")
        }

      _ ->
        nil
    end
  end

  @doc "GET /api/kit/config › payments: %{provider, mode, price, currency, label}, or nil."
  def payments do
    case payment() do
      nil -> nil
      p -> Map.put(p, "provider", payment_provider())
    end
  end

  @doc "Paid bookings: a new booking is unpaid until the guest pays."
  def paid_bookings? do
    case payment() do
      %{"mode" => "booking", "price" => price} -> price > 0
      _ -> false
    end
  end

  @doc "The products for sale (payment.mode \"products\"): kit.config.json \"products\" replaces the use case's list."
  def products do
    u = use_case()

    if obj(u["payment"])["mode"] != "products" do
      []
    else
      rows =
        case kit_config()["products"] do
          own when is_list(own) -> own
          _ -> u["products"] || []
        end

      rows |> Enum.filter(&is_map/1) |> Enum.map(&product/1) |> Enum.reject(&is_nil/1)
    end
  end

  defp product(p) do
    id =
      case p["id"] do
        v when is_binary(v) -> String.trim(v)
        v when is_integer(v) -> Integer.to_string(v)
        _ -> ""
      end

    price = to_int(p["price"])
    currency = if is_binary(p["currency"]), do: String.upcase(p["currency"]), else: ""
    image = to_string(p["imageUrl"] || p["image"] || "")

    if id != "" and price > 0 do
      %{
        "id" => String.slice(id, 0, 64),
        "name" => String.slice(to_string(p["name"] || id), 0, 120),
        "description" => String.slice(to_string(p["description"] || ""), 0, 300),
        "price" => price,
        "currency" => if(Regex.match?(@currency, currency), do: currency, else: "USD"),
        "imageUrl" => if(String.starts_with?(image, ["https://", "/"]), do: image, else: "")
      }
    end
  end

  defp to_int(v) when is_integer(v), do: v
  defp to_int(v) when is_float(v), do: trunc(v)

  defp to_int(v) when is_binary(v) do
    case Float.parse(v) do
      {n, ""} -> trunc(n)
      _ -> 0
    end
  end

  defp to_int(_), do: 0
end
