require "test_helper"

# Every theme (the 22 dashboard themes and My brand) with every use case (18): the home page and GET /api/kit/config.
class MatrixTest < KitIntegrationTest
  include ERB::Util

  test "every theme with every use case renders the home page and the config" do
    themes = KitConfig.catalog["themes"].map { |t| t["key"] } + [ "my-brand" ]
    use_cases = KitConfig.catalog["useCases"].keys
    assert_equal [ 23, 18 ], [ themes.size, use_cases.size ]
    env("KIT_BRAND_NAME" => "Bright Dental", "KIT_BRAND_PRIMARY" => "#0ea5e9")
    checked = 0
    themes.product(use_cases).each do |theme_key, use_case_key|
      theme theme_key
      use_case use_case_key
      t = KitConfig.theme
      u = KitConfig.use_case
      what = "#{theme_key} × #{use_case_key}"

      get "/", headers: { "Accept" => "text/html" }
      assert_equal 200, response.status, what
      assert_includes html, h(t["texts"]["text1"]), what
      assert_includes html, h(KitConfig.fill(u["copy"]["cta"])), what
      assert_includes html, "<title>#{h(KitConfig.app_name)}</title>", what
      assert_equal KitConfig.products.any?, html.include?("data-shop"), what
      assert_equal !u["whiteLabel"], html.include?("Video meetings by"), what

      c = get_json("/api/kit/config")
      assert_equal 200, response.status, what
      assert_equal [ theme_key, use_case_key ], [ c["theme"]["key"], c["useCase"]["key"] ], what
      assert c["theme"]["texts"]["text1"].present?, what
      assert_equal u.dig("payment", "mode").to_s, c["payments"]&.dig("mode").to_s, what
      checked += 1
    end
    assert_equal 23 * 18, checked
  end
end
