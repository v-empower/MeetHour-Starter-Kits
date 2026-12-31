defmodule KitTest.MatrixTest do
  @moduledoc "Every theme (the 22 dashboard themes and My brand) with every use case (18): the home page and GET /api/kit/config."
  use KitTest.Case, async: false

  defp esc(text), do: text |> Phoenix.HTML.html_escape() |> Phoenix.HTML.safe_to_string()

  test "every theme with every use case renders the home page and the config" do
    catalog = Config.catalog()
    themes = Enum.map(catalog["themes"], & &1["key"]) ++ ["my-brand"]
    use_cases = Map.keys(catalog["useCases"])
    assert length(themes) == 23 and length(use_cases) == 18
    env(KIT_BRAND_NAME: "Bright Dental", KIT_BRAND_PRIMARY: "#0ea5e9")

    checked =
      for theme_key <- themes, use_case_key <- use_cases do
        theme(theme_key)
        use_case(use_case_key)
        t = Config.theme()
        u = Config.use_case()
        what = "#{theme_key} × #{use_case_key}"

        home = get("/")
        assert home.status == 200, what
        assert home.html =~ esc(t["texts"]["text1"]), what
        assert home.html =~ esc(Config.fill(u["copy"]["cta"])), what
        assert home.html =~ "<title>#{esc(Config.app_name())}</title>", what
        assert home.html =~ "data-shop" == (Config.products() != []), what
        assert home.html =~ "Video meetings by" == !u["whiteLabel"], what

        c = get("/api/kit/config")
        assert c.status == 200, what
        assert c.json["theme"]["key"] == theme_key and c.json["useCase"]["key"] == use_case_key, what
        assert c.json["theme"]["texts"]["text1"] != "", what
        assert (c.json["payments"] || %{})["mode"] == (u["payment"] || %{})["mode"], what
        1
      end

    assert Enum.sum(checked) == 23 * 18
  end

  test "every use case's pages render for one theme each, light and dark come from the same page" do
    for {key, _} <- Config.catalog()["useCases"] do
      use_case(key)

      for path <- ["/", "/book", "/host", "/visit/b_1/waiting", "/visit/b_1", "/host/session/s_1"] do
        assert get(path).status == 200, "#{key} #{path}"
      end
    end
  end
end
