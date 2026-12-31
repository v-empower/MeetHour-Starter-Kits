defmodule Kit.Conference do
  @moduledoc """
  How this kit's meetings look and behave, in Meet Hour's own terms:
   - ui: Conference UI Settings (Dashboard › Conference UI Settings): TOOLBAR_BUTTONS, colours, logo, tours ...
     Sent as ui_config with every join token; Meet Hour merges it on top of the account's saved Conference UI Settings.
   - config: Config Settings (Dashboard › Config Settings): pre-join page, e-mail field, video quality, start muted ...
     Sent as config only when the kit uses its own (configSource "kit"): Meet Hour then uses it instead of the
     account's saved Config Settings for that token. With "account" the account's Config Settings apply.
   - meetingOptions: Schedule Meeting options (whiteboard, breakout rooms, lobby ...).
  Layers, last wins: use case preset → theme colours → kit.config.json conference (account snapshot, then ui/config)
  → the host dashboard's Meeting settings (kept in the store's settings).
  """
  alias Kit.{Config, Store}

  @hex ~r/^#[0-9a-f]{6}$/i

  # The silent observer's read-only toolbar (contract › Silent observer): no microphone, camera, chat or sharing.
  @ghost_toolbar ~w(closedcaptions filmstrip fullscreen hangup horizontalstrip stage stageview tileview videoquality)
  def ghost_toolbar, do: @ghost_toolbar

  defp obj(%{} = value), do: value
  defp obj(_), do: %{}

  defp list(value) when is_list(value), do: value
  defp list(_), do: nil

  defp first_set(values), do: Enum.find(values, &(&1 != nil))

  @doc "The theme's colours as Conference UI Settings."
  def theme_ui do
    c = Config.theme()["colors"]
    hex? = &Regex.match?(@hex, to_string(&1 || ""))

    %{"THEME_STYLE" => "solid"}
    |> then(
      &if(hex?.(c["primary"]),
        do: Map.merge(&1, %{"BRAND_WATERMARK_BACKGROUND" => c["primary"], "ACCENT1_COLOR" => c["primary"]}),
        else: &1
      )
    )
    |> then(&if(hex?.(c["dark"]), do: Map.put(&1, "SECONDARY_COLOR", c["dark"]), else: &1))
    |> then(&if(hex?.(c["accent"]), do: Map.put(&1, "ACCENT2_COLOR", c["accent"]), else: &1))
  end

  @doc "The effective settings for the next join: %{toolbar, ui, config, meetingOptions, themeColors, configSource}."
  def settings do
    preset = Config.use_case()["conference"]
    own = obj(Config.kit_config()["conference"])
    account = obj(own["account"])
    host = obj(Store.setting("conference"))

    theme_colors = first_set([host["themeColors"], own["themeColors"], true]) not in [false, 0, ""]
    logo = Config.theme()["logo"]

    ui =
      obj(preset["ui"])
      |> Map.put("APP_NAME", String.slice(Config.app_name(), 0, 60))
      |> then(&if(theme_colors, do: Map.merge(&1, theme_ui()), else: &1))
      |> then(
        &if(is_binary(logo) and String.starts_with?(logo, "https://"),
          do: Map.put(&1, "DEFAULT_LOGO_URL", logo),
          else: &1
        )
      )
      |> Map.merge(obj(account["ui"]))
      |> Map.merge(obj(own["ui"]))

    toolbar =
      first_set([
        list(host["toolbar"]),
        list(obj(own["ui"])["TOOLBAR_BUTTONS"]),
        list(obj(account["ui"])["TOOLBAR_BUTTONS"]),
        preset["toolbar"]
      ])

    config =
      obj(preset["config"])
      |> Map.merge(obj(account["config"]))
      |> Map.merge(obj(own["config"]))
      |> Map.merge(obj(host["config"]))

    # Demo meetings always use the kit's Config Settings; live meetings follow the host's choice (default: the kit's
    # when kit.config.json sets any, else the account's saved Config Settings).
    config_source =
      cond do
        Config.demo?() -> "kit"
        host["configSource"] -> host["configSource"]
        own["config"] != nil or account["config"] != nil -> "kit"
        true -> "account"
      end

    %{
      "toolbar" => valid(toolbar),
      "ui" => Map.delete(ui, "TOOLBAR_BUTTONS"),
      "config" => config,
      "meetingOptions" => List.wrap(preset["meeting_options"]),
      "themeColors" => theme_colors,
      "configSource" => config_source
    }
  end

  @doc "The settings for the silent observer: the ghost toolbar (sent as ui_config.TOOLBAR_BUTTONS too)."
  def for_observer(s \\ nil), do: Map.put(s || settings(), "toolbar", @ghost_toolbar)

  @doc """
  ui_config for Generate JWT, the observer's token and the demo token. applyMeetingSettings "true": the meeting applies
  the token's settings (TOOLBAR_BUTTONS among them); native apps take their toolbar only from the token, and only
  with it.
  """
  def ui_config(s \\ nil) do
    s = s || settings()
    Map.merge(s["ui"], %{"applyMeetingSettings" => "true", "TOOLBAR_BUTTONS" => s["toolbar"]})
  end

  @doc "config for Generate JWT, or nil to keep the account's Config Settings."
  def config_for(s \\ nil) do
    s = s || settings()
    if s["configSource"] == "kit" and s["config"] != %{}, do: s["config"]
  end

  @doc """
  Feature flags for the mobile SDKs, from the toolbar and config. Only flags the published SDKs act on: chat,
  raise-hand and close-captions are left out because the mobile meeting ignores them (its toolbar comes from the
  token's ui_config.TOOLBAR_BUTTONS instead).
  """
  def feature_flags(s \\ nil) do
    s = s || settings()
    toolbar = s["toolbar"]

    %{
      "invite.enabled" => "invite" in toolbar,
      "recording.enabled" => "recording" in toolbar,
      "live-streaming.enabled" => "livestreaming" in toolbar,
      "tile-view.enabled" => "tileview" in toolbar,
      "video-share.enabled" => "sharedvideo" in toolbar,
      "toolbox.enabled" => toolbar != [],
      "prejoinpage.enabled" => s["config"]["prejoinPageEnabled"] != false,
      "welcomepage.enabled" => false
    }
  end

  @doc "What the SDKs and the mobile apps get with a join: %{toolbar, config, featureFlags}."
  def for_join(s \\ nil) do
    s = s || settings()
    %{"toolbar" => s["toolbar"], "config" => s["config"], "featureFlags" => feature_flags(s)}
  end

  @doc "Keep only toolbar buttons Meet Hour knows (kit/catalog.json › conference.toolbar), in the given order."
  def valid(toolbar) do
    known = MapSet.new(Config.catalog()["conference"]["toolbar"], & &1["value"])
    Enum.filter(toolbar || [], &(is_binary(&1) and MapSet.member?(known, &1)))
  end

  defp number(v) when is_number(v), do: v

  defp number(v) when is_binary(v) do
    case Float.parse(String.trim(v)) do
      {n, ""} -> n
      _ -> 0
    end
  end

  defp number(_), do: 0

  @doc "Save the host's Meeting settings; unknown buttons, options and values are dropped."
  def save_host_choice(data) do
    clean =
      %{}
      |> then(&if(is_list(data["toolbar"]), do: Map.put(&1, "toolbar", valid(data["toolbar"])), else: &1))
      |> then(&if(is_boolean(data["themeColors"]), do: Map.put(&1, "themeColors", data["themeColors"]), else: &1))
      |> then(
        &if(data["configSource"] in ["kit", "account"], do: Map.put(&1, "configSource", data["configSource"]), else: &1)
      )
      |> then(&if(is_map(data["config"]), do: Map.put(&1, "config", clean_config(data["config"])), else: &1))

    Store.set_setting("conference", clean)
    settings()
  end

  defp clean_config(given) do
    for o <- Config.catalog()["conference"]["configOptions"], Map.has_key?(given, o["key"]), into: %{} do
      v = given[o["key"]]

      value =
        case o["kind"] do
          "bool" ->
            v == true or v == "true"

          "int" ->
            trunc(max(o["min"] || 0, min(o["max"] || 100, number(v))))

          "enum" ->
            if (is_binary(v) or is_number(v)) and to_string(v) in (o["values"] || []), do: to_string(v), else: :drop

          _ ->
            :drop
        end

      {o["key"], value}
    end
    |> Map.reject(fn {_, v} -> v == :drop end)
  end

  @doc "Back to the use case preset (and kit.config.json)."
  def reset_host_choice do
    Store.forget_setting("conference")
    settings()
  end
end
