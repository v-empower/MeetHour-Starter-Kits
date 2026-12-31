# Theme tokens (light and dark) from the dashboard theme palette, used as CSS variables by the page layout. The same
# colour maths as the other kit stacks (web/nextjs/lib/theme.ts, mobile/src/theme.ts), so web and mobile look alike.
module ThemeCss
  LEADING_HEX = /\A[0-9a-f]+/i
  SAFE = /\A#[0-9a-f]{3,8}\z/i

  module_function

  def hex_to_rgb(color)
    h = color.to_s.sub("#", "").strip
    h = h.chars.map { |c| c * 2 }.join if h.length == 3
    # Like parseInt(h.slice(0, 6), 16): the leading hex digits count, anything else gives black.
    digits = h[0, 6].to_s[LEADING_HEX]
    return [ 0, 0, 0 ] unless digits
    n = digits.to_i(16)
    [ (n >> 16) & 255, (n >> 8) & 255, n & 255 ]
  end

  def rgb_to_hex(rgb)
    # Math.round: halves go up.
    "#" + rgb.map { |v| format("%02x", (v + 0.5).floor.clamp(0, 255)) }.join
  end

  # Mix colour a with b; amount 0 = a, 1 = b.
  def mix(a, b, amount)
    x = hex_to_rgb(a)
    y = hex_to_rgb(b)
    rgb_to_hex((0..2).map { |i| x[i] + (y[i] - x[i]) * amount })
  end

  # WCAG relative luminance.
  def luminance(color)
    r, g, b = hex_to_rgb(color).map do |v|
      s = v / 255.0
      s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055)**2.4
    end
    0.2126 * r + 0.7152 * g + 0.0722 * b
  end

  def contrast(a, b)
    l1, l2 = [ luminance(a), luminance(b) ].sort.reverse
    (l1 + 0.05) / (l2 + 0.05)
  end

  # Darken (towards black) until text on the colour reaches the contrast ratio.
  def readable_on(color, text, ratio = 4.5)
    c = color
    20.times do
      break if contrast(c, text) >= ratio
      c = mix(c, "#000000", 0.08)
    end
    c
  end

  # A colour as written when it is a hex colour, else normalised to one (it goes into a <style> element).
  def safe(color)
    SAFE.match?(color.to_s) ? color.to_s : rgb_to_hex(hex_to_rgb(color))
  end

  def tokens(theme)
    colors = theme["colors"]
    primary = colors["primary"]
    dark = colors["dark"]
    on_primary = "#ffffff"
    light = {
      "--primary" => readable_on(primary, on_primary, 4.5),
      "--primary-hover" => readable_on(colors["primary_hover"], on_primary, 4.5),
      "--on-primary" => on_primary,
      "--accent" => safe(colors["accent"]),
      "--brand-dark" => safe(dark),
      "--link" => readable_on(primary, "#ffffff", 4.5),
      "--bg" => "#ffffff",
      "--surface" => mix(primary, "#ffffff", 0.94),
      "--card" => "#ffffff",
      "--text" => "#0f172a",
      "--muted" => "#475569",
      "--border" => mix(primary, "#e2e8f0", 0.8),
      "--band-bg" => readable_on(dark, "#ffffff", 7),
      "--band-text" => "#ffffff",
      "--band-muted" => mix(primary, "#ffffff", 0.82)
    }
    dark_bg = mix(dark, "#000000", 0.55)
    dark_tokens = light.merge(
      "--link" => mix(primary, "#ffffff", 0.45),
      "--bg" => dark_bg,
      "--surface" => mix(dark_bg, "#ffffff", 0.05),
      "--card" => mix(dark_bg, "#ffffff", 0.08),
      "--text" => "#e5e7eb",
      "--muted" => "#a3adbb",
      "--border" => mix(dark_bg, "#ffffff", 0.16),
      "--band-bg" => mix(dark_bg, "#ffffff", 0.04),
      "--band-muted" => "#cbd5e1"
    )
    { "light" => light, "dark" => dark_tokens }
  end

  def css_vars(values)
    values.map { |k, v| "#{k}:#{v}" }.join(";")
  end

  # The page's colour rules: light by default, dark with the system setting, and the switch's choice (data-scheme on
  # <html>) over both.
  def css(theme)
    t = tokens(theme)
    light = css_vars(t["light"])
    dark = css_vars(t["dark"])
    ":root{#{light};color-scheme:light}\n" \
      "@media (prefers-color-scheme: dark){:root:not([data-scheme=\"light\"]){#{dark};color-scheme:dark}}\n" \
      ":root[data-scheme=\"dark\"]{#{dark};color-scheme:dark}"
  end
end
