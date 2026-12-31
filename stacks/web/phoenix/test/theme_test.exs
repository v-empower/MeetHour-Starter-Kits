defmodule KitTest.ThemeTest do
  @moduledoc "Themes: the 22 dashboard themes and My brand, their light and dark tokens, and the kit folder's .env reader."
  use KitTest.Case, async: false

  alias Kit.Theme

  test "reads all 22 dashboard themes and defaults to clinic" do
    assert length(Config.catalog()["themes"]) == 22
    assert Config.theme()["key"] == "clinic" and Config.use_case()["key"] == "telehealth"
  end

  test "computes the same tokens as the other kit stacks" do
    # fixtures/theme-tokens.json: the Next.js kit's lib/theme.ts output for the 22 themes.
    expected = File.read!(Path.join(__DIR__, "fixtures/theme-tokens.json")) |> Jason.decode!()

    for t <- Config.catalog()["themes"] do
      tokens = Theme.tokens(t)
      assert Map.new(tokens.light) == expected[t["key"]]["light"], t["key"]
      assert Map.new(tokens.dark) == expected[t["key"]]["dark"], t["key"]
    end
  end

  test "keeps buttons and text readable in every theme, light and dark" do
    for t <- Config.catalog()["themes"] do
      light = Map.new(Theme.tokens(t).light)
      dark = Map.new(Theme.tokens(t).dark)
      assert Theme.contrast(light["--primary"], light["--on-primary"]) >= 4.5, t["key"]
      assert Theme.contrast(light["--text"], light["--bg"]) >= 7, t["key"]
      assert Theme.contrast(dark["--text"], dark["--bg"]) >= 7, t["key"]
      assert Theme.contrast(light["--band-text"], light["--band-bg"]) >= 4.5, t["key"]
    end
  end

  test "colour maths" do
    assert Theme.hex_to_rgb("#f80") == [255, 136, 0]
    assert Theme.hex_to_rgb("nothing") == [0, 0, 0]
    assert Theme.mix("#000000", "#ffffff", 0.5) == "#808080"
    assert abs(Theme.contrast("#000000", "#ffffff") - 21) < 0.001
    assert Theme.safe("red;}</style>") == "#000000"
  end

  test "KIT_THEME and KIT_USE_CASE override kit.config.json and unknown keys fall back" do
    theme("legal")
    use_case("webinar")
    assert Config.theme()["key"] == "legal" and Config.use_case()["key"] == "webinar"
    theme("no-such-theme")
    use_case("no-such-use-case")
    assert Config.theme()["key"] == "clinic" and Config.use_case()["key"] == "telehealth"
  end

  test "the use case defaults to the theme's own" do
    kit_config(%{theme: "education"})
    assert Config.use_case()["key"] == "classroom"
  end

  test "My brand from the env over kit.config.json" do
    kit_config(%{
      theme: "my-brand",
      brand: %{name: "From config", colors: %{primary: "#111111"}, texts: %{text1: "Our own words", text2: ""}}
    })

    env(
      KIT_BRAND_NAME: "Bright Dental",
      KIT_BRAND_PRIMARY: "#0EA5E9",
      KIT_BRAND_ACCENT: "#f59e0b",
      KIT_BRAND_LOGO_URL: "http://insecure.example/logo.png"
    )

    t = Config.theme()
    assert t["key"] == "my-brand" and t["name"] == "Bright Dental" and Config.app_name() == "Bright Dental"

    assert t["colors"] == %{
             "primary" => "#0ea5e9",
             "primary_hover" => "#0ea5e9",
             "dark" => Config.mix_dark("#0ea5e9"),
             "accent" => "#f59e0b",
             "on_primary" => "#ffffff"
           }

    # Only https logos.
    assert t["logo"] == nil
    assert t["texts"]["text1"] == "Our own words"
    # Empty brand texts keep the theme's.
    assert t["texts"]["text2"] == Config.find_theme("corporate")["texts"]["text2"]
    env(KIT_BRAND_LOGO_URL: "https://cdn.example/logo.png")
    assert Config.theme()["logo"] == "https://cdn.example/logo.png"
  end

  test "fills texts with the use case's words" do
    use_case("classroom")
    u = Config.use_case()

    assert Config.fill("{host} starts the {noun}") ==
             "#{String.capitalize(u["hostLabel"])} starts the #{u["session"]["noun"]}"

    assert Config.fill("{unknown} stays") == "{unknown} stays"
  end

  test "reads the kit folder's .env like docker compose" do
    parsed =
      Kit.EnvFile.parse(
        "# comment\nKIT_BRAND_PRIMARY=#0ea5e9\nKIT_BRAND_NAME=Bright Dental  # note\nexport A=\"two words\"\nC=\"line\\nnext\"\nB='single # kept'\nnot a line\n"
      )

    assert parsed == %{
             "KIT_BRAND_PRIMARY" => "#0ea5e9",
             "KIT_BRAND_NAME" => "Bright Dental",
             "A" => "two words",
             "C" => "line\nnext",
             "B" => "single # kept"
           }
  end
end
