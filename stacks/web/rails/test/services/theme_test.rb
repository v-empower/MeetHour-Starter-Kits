require "test_helper"

# Themes: the 22 dashboard themes and My brand, their light and dark tokens, the kit folder's .env reader, and times.
class ThemeTest < KitUnitTest
  test "reads all 22 dashboard themes and defaults to clinic" do
    assert_equal 22, KitConfig.catalog["themes"].size
    assert_equal "clinic", KitConfig.theme["key"]
    assert_equal "telehealth", KitConfig.use_case["key"]
  end

  test "computes the same tokens as the other kit stacks" do
    # fixtures/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes.
    expected = JSON.parse(File.read(FIXTURES.join("theme-tokens.json")))
    KitConfig.catalog["themes"].each { |t| assert_equal expected[t["key"]], ThemeCss.tokens(t), t["key"] }
  end

  test "keeps buttons and text readable in every theme, light and dark" do
    KitConfig.catalog["themes"].each do |t|
      light, dark = ThemeCss.tokens(t).values_at("light", "dark")
      assert_operator ThemeCss.contrast(light["--primary"], light["--on-primary"]), :>=, 4.5, t["key"]
      assert_operator ThemeCss.contrast(light["--text"], light["--bg"]), :>=, 7, t["key"]
      assert_operator ThemeCss.contrast(dark["--text"], dark["--bg"]), :>=, 7, t["key"]
      assert_operator ThemeCss.contrast(light["--band-text"], light["--band-bg"]), :>=, 4.5, t["key"]
    end
  end

  test "colour maths" do
    assert_equal [ 255, 136, 0 ], ThemeCss.hex_to_rgb("#f80")
    assert_equal [ 0, 0, 0 ], ThemeCss.hex_to_rgb("nothing")
    assert_equal "#808080", ThemeCss.mix("#000000", "#ffffff", 0.5)
    assert_in_delta 21, ThemeCss.contrast("#000000", "#ffffff"), 0.001
    assert_equal "#000000", ThemeCss.safe("red;}</style>")
  end

  test "KIT_THEME and KIT_USE_CASE override kit.config.json and unknown keys fall back" do
    theme "legal"
    use_case "webinar"
    assert_equal [ "legal", "webinar" ], [ KitConfig.theme["key"], KitConfig.use_case["key"] ]
    theme "no-such-theme"
    use_case "no-such-use-case"
    assert_equal [ "clinic", "telehealth" ], [ KitConfig.theme["key"], KitConfig.use_case["key"] ]
  end

  test "the use case defaults to the theme's own" do
    kit_config("theme" => "education")
    assert_equal "classroom", KitConfig.use_case["key"]
  end

  test "my brand from the env over kit.config.json" do
    kit_config("theme" => "my-brand", "brand" => { "name" => "From config", "colors" => { "primary" => "#111111" }, "texts" => { "text1" => "Our own words", "text2" => "" } })
    env("KIT_BRAND_NAME" => "Bright Dental", "KIT_BRAND_PRIMARY" => "#0EA5E9", "KIT_BRAND_ACCENT" => "#f59e0b", "KIT_BRAND_LOGO_URL" => "http://insecure.example/logo.png")
    t = KitConfig.theme
    assert_equal "my-brand", t["key"]
    assert_equal [ "Bright Dental", "Bright Dental" ], [ t["name"], KitConfig.app_name ]
    assert_equal({ "primary" => "#0ea5e9", "primary_hover" => "#0ea5e9", "dark" => KitConfig.mix_dark("#0ea5e9"), "accent" => "#f59e0b", "on_primary" => "#ffffff" }, t["colors"])
    assert_nil t["logo"] # only https logos
    assert_equal "Our own words", t["texts"]["text1"]
    assert_equal KitConfig.find_theme("corporate")["texts"]["text2"], t["texts"]["text2"] # empty brand texts keep the theme's
    env("KIT_BRAND_LOGO_URL" => "https://cdn.example/logo.png")
    assert_equal "https://cdn.example/logo.png", KitConfig.theme["logo"]
  end

  test "fills texts with the use case words" do
    use_case "classroom"
    host = KitConfig.use_case["hostLabel"].downcase
    assert_equal "#{host[0].upcase}#{host[1..]} starts the #{KitConfig.use_case['session']['noun']}", KitConfig.fill("{host} starts the {noun}")
    assert_equal "{unknown} stays", KitConfig.fill("{unknown} stays")
  end

  test "reads the kit folder's .env like docker compose" do
    parsed = EnvFile.parse("# comment\nKIT_BRAND_PRIMARY=#0ea5e9\nKIT_BRAND_NAME=Bright Dental  # note\nexport A=\"two words\"\nC=\"line\\nnext\"\nB='single # kept'\nnot a line\n")
    assert_equal({ "KIT_BRAND_PRIMARY" => "#0ea5e9", "KIT_BRAND_NAME" => "Bright Dental", "A" => "two words", "C" => "line\nnext", "B" => "single # kept" }, parsed)
  end

  test "times are ISO-8601 UTC with milliseconds and requests are read strictly" do
    assert_equal "2027-01-04T09:00:00.000Z", KitTime.iso(Time.utc(2027, 1, 4, 9))
    assert_equal Time.utc(2027, 1, 4, 8, 30), KitTime.parse("2027-01-04T10:00:00+01:30")
    assert_equal Time.utc(2027, 1, 4, 9, 0, 0.5r), KitTime.parse("2027-01-04T09:00:00.5Z")
    [ "2027-02-30T09:00:00Z", "2027-01-04T24:00:00Z", "soon", "2027-01-04T09:00:00Z\nx", nil, 5 ].each { |bad| assert_nil KitTime.parse(bad), bad.inspect }
    assert_equal Time.utc(2027, 1, 4, 8), KitTime.zoned("2027-01-04", 9, 0, "Europe/Berlin")
  end

  test "an unknown KIT_TIMEZONE falls back to UTC" do
    env("KIT_TIMEZONE" => "Mars/Olympus")
    assert_equal "UTC", KitConfig.timezone
    env("KIT_TIMEZONE" => "Asia/Kolkata")
    assert_equal "Asia/Kolkata", KitConfig.timezone
  end
end
