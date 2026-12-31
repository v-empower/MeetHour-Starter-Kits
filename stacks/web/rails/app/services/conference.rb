# How this kit's meetings look and behave, in Meet Hour's own terms:
#  - ui: Conference UI Settings (Dashboard › Conference UI Settings): TOOLBAR_BUTTONS, colours, logo, tours ...
#    Sent as ui_config with every join token; Meet Hour merges it on top of the account's saved Conference UI Settings.
#  - config: Config Settings (Dashboard › Config Settings): pre-join page, e-mail field, video quality, start muted ...
#    Sent as config only when the kit uses its own (configSource "kit"): Meet Hour then uses it instead of the
#    account's saved Config Settings for that token. With "account" the account's Config Settings apply.
#  - meetingOptions: Schedule Meeting options (whiteboard, breakout rooms, lobby ...).
# Layers, last wins: use case preset → theme colours → kit.config.json conference (account snapshot, then ui/config)
# → the host dashboard's Meeting settings (kept in the settings table).
module Conference
  HEX = /\A#[0-9a-f]{6}\z/i

  # The silent observer's read-only toolbar (contract › Silent observer): no microphone, camera, chat or sharing.
  GHOST_TOOLBAR = %w[closedcaptions filmstrip fullscreen hangup horizontalstrip stage stageview tileview videoquality].freeze

  module_function

  # The theme's colours as Conference UI Settings.
  def theme_ui
    c = KitConfig.theme["colors"]
    out = { "THEME_STYLE" => "solid" }
    if HEX.match?(c["primary"].to_s)
      out["BRAND_WATERMARK_BACKGROUND"] = c["primary"]
      out["ACCENT1_COLOR"] = c["primary"]
    end
    out["SECONDARY_COLOR"] = c["dark"] if HEX.match?(c["dark"].to_s)
    out["ACCENT2_COLOR"] = c["accent"] if HEX.match?(c["accent"].to_s)
    out
  end

  # The effective settings for the next join: { toolbar, ui, config, meetingOptions, themeColors, configSource }.
  def settings
    preset = KitConfig.use_case["conference"]
    own = obj(KitConfig.kit_config["conference"])
    account = obj(own["account"])
    host = obj(Setting.get("conference"))

    theme_colors = truthy?(first(host["themeColors"], own["themeColors"], true))
    ui = obj(preset["ui"]).merge("APP_NAME" => KitConfig.app_name[0, 60])
    ui.merge!(theme_ui) if theme_colors
    logo = KitConfig.theme["logo"]
    ui["DEFAULT_LOGO_URL"] = logo if logo.is_a?(String) && logo.start_with?("https://")
    ui.merge!(obj(account["ui"]))
    ui.merge!(obj(own["ui"]))

    toolbar = first(list(host["toolbar"]), list(obj(own["ui"])["TOOLBAR_BUTTONS"]),
                    list(obj(account["ui"])["TOOLBAR_BUTTONS"]), preset["toolbar"])
    ui.delete("TOOLBAR_BUTTONS")

    config = obj(preset["config"]).merge(obj(account["config"]), obj(own["config"]), obj(host["config"]))

    # Demo meetings always use the kit's Config Settings; live meetings follow the host's choice (default: the kit's
    # when kit.config.json sets any, else the account's saved Config Settings).
    config_source = if KitConfig.demo? then "kit"
    else
      host["configSource"].presence || (own["config"].nil? && account["config"].nil? ? "account" : "kit")
    end

    {
      "toolbar" => valid(toolbar), "ui" => ui, "config" => config,
      "meetingOptions" => Array(preset["meeting_options"]), "themeColors" => theme_colors, "configSource" => config_source
    }
  end

  # The settings for the silent observer: the ghost toolbar (sent as ui_config.TOOLBAR_BUTTONS too).
  def for_observer(s = settings)
    s.merge("toolbar" => GHOST_TOOLBAR.dup)
  end

  # ui_config for Generate JWT, the observer's token and the demo token. applyMeetingSettings "true": the meeting
  # applies the token's settings (TOOLBAR_BUTTONS among them); native apps take their toolbar only from the token, and
  # only with it.
  def ui_config(s = settings)
    s["ui"].merge("applyMeetingSettings" => "true", "TOOLBAR_BUTTONS" => s["toolbar"])
  end

  # config for Generate JWT, or nil to keep the account's Config Settings.
  def config_for(s = settings)
    s["configSource"] == "kit" && s["config"].present? ? s["config"] : nil
  end

  # Feature flags for the mobile SDKs, from the toolbar and config. Only flags the published SDKs act on: chat,
  # raise-hand and close-captions are left out because the mobile meeting ignores them (its toolbar comes from the
  # token's ui_config.TOOLBAR_BUTTONS instead).
  def feature_flags(s = settings)
    toolbar = s["toolbar"]
    {
      "invite.enabled" => toolbar.include?("invite"),
      "recording.enabled" => toolbar.include?("recording"),
      "live-streaming.enabled" => toolbar.include?("livestreaming"),
      "tile-view.enabled" => toolbar.include?("tileview"),
      "video-share.enabled" => toolbar.include?("sharedvideo"),
      "toolbox.enabled" => toolbar.any?,
      "prejoinpage.enabled" => s["config"]["prejoinPageEnabled"] != false,
      "welcomepage.enabled" => false
    }
  end

  # What the SDKs and the mobile apps get with a join: { toolbar, config, featureFlags }.
  def for_join(s = settings)
    { "toolbar" => s["toolbar"], "config" => s["config"].dup, "featureFlags" => feature_flags(s) }
  end

  # Save the host's Meeting settings; unknown buttons, options and values are dropped.
  def save_host_choice(data)
    clean = {}
    clean["toolbar"] = valid(data["toolbar"].map { |v| v.is_a?(String) ? v : "" }) if data["toolbar"].is_a?(Array)
    clean["themeColors"] = data["themeColors"] if [ true, false ].include?(data["themeColors"])
    clean["configSource"] = data["configSource"] if %w[kit account].include?(data["configSource"])
    if data["config"].is_a?(Hash)
      given = data["config"]
      clean["config"] = {}
      KitConfig.catalog["conference"]["configOptions"].each do |o|
        key = o["key"]
        next unless given.key?(key)
        v = given[key]
        case o["kind"]
        when "bool" then clean["config"][key] = v == true || v == "true"
        when "int" then clean["config"][key] = number(v).clamp(o.fetch("min", 0), o.fetch("max", 100)).to_i
        when "enum"
          clean["config"][key] = v.to_s if (v.is_a?(String) || v.is_a?(Numeric)) && Array(o["values"]).include?(v.to_s)
        end
      end
    end
    Setting.put("conference", clean)
    settings
  end

  # Back to the use case preset (and kit.config.json).
  def reset_host_choice
    Setting.forget("conference")
    settings
  end

  # Keep only toolbar buttons Meet Hour knows (kit/catalog.json › conference.toolbar), in the given order.
  def valid(toolbar)
    known = KitConfig.catalog["conference"]["toolbar"].map { |t| t["value"] }
    Array(toolbar).select { |v| v.is_a?(String) && known.include?(v) }
  end

  def number(v)
    return 0.0 if v == true || v == false
    n = Float(v)
    n.finite? ? n : 0.0
  rescue ArgumentError, TypeError
    0.0
  end

  # The first value that is not nil (JavaScript's ??).
  def first(*values) = values.find { |v| !v.nil? }

  # JavaScript's truthiness, as the other kit stacks read themeColors.
  def truthy?(v) = !(v.nil? || v == false || v == 0 || v == "")

  def obj(value) = value.is_a?(Hash) ? value : {}
  def list(value) = value.is_a?(Array) ? value : nil
end
