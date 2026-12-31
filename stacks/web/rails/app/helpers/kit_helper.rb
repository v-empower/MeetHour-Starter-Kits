# What the page layout and the views use: the brand, the theme colours, Feather icons, prices and asset links.
module KitHelper
  # Currencies without minor units (Stripe's zero-decimal currencies) and the symbols the shop writes prices with.
  ZERO_DECIMAL = %w[BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF].freeze
  SYMBOLS = { "USD" => "$", "EUR" => "€", "GBP" => "£", "INR" => "₹", "JPY" => "¥", "AUD" => "A$", "CAD" => "CA$",
              "NZD" => "NZ$", "SGD" => "S$", "HKD" => "HK$", "BRL" => "R$", "MXN" => "MX$" }.freeze

  # Feather icons (config/feather-icons.json: feather-icons 4.29.2, MIT licence, https://feathericons.com), the set
  # the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
  def self.feather
    @feather ||= JSON.parse(File.read(Rails.root.join("config", "feather-icons.json")))
  end

  def kit_theme = KitConfig.theme
  def kit_use_case = KitConfig.use_case
  def app_name = KitConfig.app_name
  def demo_mode? = KitConfig.demo?
  def fill(text, extra = {}) = KitConfig.fill(text, extra)

  # The page's colours (light, dark with the system setting, the switch's choice over both) for a <style> element.
  def theme_css = ThemeCss.css(kit_theme).html_safe

  def description = kit_theme["texts"]["text2"].presence || kit_theme["summary"].to_s

  # The header's booking link: use cases with a booking page, and the queue.
  def book_link? = kit_use_case["pages"].include?("book") || kit_use_case["flow"] == "queue"

  def book_label
    u = kit_use_case
    fill(u["flow"] == "queue" ? u["copy"]["cta"] : u["copy"]["book"]["title"])
  end

  # An inline Feather icon (decorative unless it has a label).
  def icon(name, size = 22, label: nil)
    icons = KitHelper.feather
    key = icons.key?(name) ? name : "circle"
    a11y = label.nil? ? 'aria-hidden="true" focusable="false"' : %(aria-hidden="false" focusable="false" role="img" aria-label="#{ERB::Util.h(label)}")
    svg = %(<svg xmlns="http://www.w3.org/2000/svg" width="#{size.to_i}" height="#{size.to_i}" viewBox="0 0 24 24" fill="none" ) +
          %(stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="feather feather-#{ERB::Util.h(key)}" ) +
          %(#{a11y}>#{icons[key]}</svg>)
    %(<span style="display:inline-flex;line-height:0">#{svg}</span>).html_safe
  end

  # An amount in minor units (cents) as text ("$32.00", "¥500", "12.00 CHF"). The page scripts format the rest.
  def money(amount, currency)
    c = currency.to_s.upcase
    n = ZERO_DECIMAL.include?(c) ? amount.to_s : format("%d.%02d", amount / 100, amount % 100)
    n = ActiveSupport::NumberHelper.number_to_delimited(n)
    SYMBOLS.key?(c) ? "#{SYMBOLS[c]}#{n}" : "#{n} #{c}"
  end

  # Root-relative URL of a file in public/, with its modification time so browsers fetch a changed file again.
  def kit_asset(path)
    file = Rails.public_path.join(path)
    File.file?(file) ? "/#{path}?v=#{File.mtime(file).to_i}" : "/#{path}"
  end

  # JSON for a <script type="application/json"> element ("<", ">" and "&" escaped, so it cannot end the element).
  def script_json(data) = json_escape(data.to_json).html_safe
end
