defmodule Kit.Theme do
  @moduledoc """
  Theme tokens (light and dark) from the dashboard theme palette, used as CSS variables by the page layout. The same
  colour maths as the other kit stacks (web/lib/theme.ts, mobile/src/theme.ts, mobile/lib/theme.dart), so web and
  mobile look alike.
  """
  import Bitwise

  @safe ~r/^#[0-9a-f]{3,8}$/i

  def hex_to_rgb(hex) do
    h = hex |> to_string() |> String.replace("#", "", global: false) |> String.trim()
    h = if String.length(h) == 3, do: h |> String.graphemes() |> Enum.map_join(&(&1 <> &1)), else: h

    # Like parseInt(h.slice(0, 6), 16): the leading hex digits count, anything else gives black.
    case Regex.run(~r/^[0-9a-f]+/i, String.slice(h, 0, 6)) do
      [digits] ->
        n = String.to_integer(digits, 16)
        [n >>> 16 &&& 255, n >>> 8 &&& 255, n &&& 255]

      nil ->
        [0, 0, 0]
    end
  end

  def rgb_to_hex(rgb) do
    "#" <>
      Enum.map_join(rgb, fn v ->
        v
        |> js_round()
        |> max(0)
        |> min(255)
        |> Integer.to_string(16)
        |> String.pad_leading(2, "0")
        |> String.downcase()
      end)
  end

  # Math.round: halves go up.
  defp js_round(v), do: floor(v + 0.5)

  @doc "Mix colour a with b; amount 0 = a, 1 = b."
  def mix(a, b, amount) do
    x = hex_to_rgb(a)
    y = hex_to_rgb(b)
    rgb_to_hex(for i <- 0..2, do: Enum.at(x, i) + (Enum.at(y, i) - Enum.at(x, i)) * amount)
  end

  @doc "WCAG relative luminance."
  def luminance(hex) do
    [r, g, b] =
      for v <- hex_to_rgb(hex) do
        s = v / 255
        if s <= 0.03928, do: s / 12.92, else: :math.pow((s + 0.055) / 1.055, 2.4)
      end

    0.2126 * r + 0.7152 * g + 0.0722 * b
  end

  def contrast(a, b) do
    [l1, l2] = Enum.sort([luminance(a), luminance(b)], :desc)
    (l1 + 0.05) / (l2 + 0.05)
  end

  @doc "Darken (towards black) until text on the colour reaches the contrast ratio."
  def readable_on(color, text, ratio \\ 4.5), do: darken(color, text, ratio, 0)

  defp darken(c, text, ratio, i) do
    if i < 20 and contrast(c, text) < ratio, do: darken(mix(c, "#000000", 0.08), text, ratio, i + 1), else: c
  end

  @doc "A colour as written when it is a hex colour, else normalised to one (it goes into a <style> element)."
  def safe(color) do
    c = to_string(color || "")
    if Regex.match?(@safe, c), do: c, else: rgb_to_hex(hex_to_rgb(c))
  end

  @doc "The light and dark CSS variables, in order (a keyword-like list of {name, value})."
  def tokens(theme) do
    colors = theme["colors"]
    primary = colors["primary"]
    dark = colors["dark"]
    on_primary = "#ffffff"

    light = [
      {"--primary", readable_on(primary, on_primary, 4.5)},
      {"--primary-hover", readable_on(colors["primary_hover"], on_primary, 4.5)},
      {"--on-primary", on_primary},
      {"--accent", safe(colors["accent"])},
      {"--brand-dark", safe(dark)},
      {"--link", readable_on(primary, "#ffffff", 4.5)},
      {"--bg", "#ffffff"},
      {"--surface", mix(primary, "#ffffff", 0.94)},
      {"--card", "#ffffff"},
      {"--text", "#0f172a"},
      {"--muted", "#475569"},
      {"--border", mix(primary, "#e2e8f0", 0.8)},
      {"--band-bg", readable_on(dark, "#ffffff", 7)},
      {"--band-text", "#ffffff"},
      {"--band-muted", mix(primary, "#ffffff", 0.82)}
    ]

    dark_bg = mix(dark, "#000000", 0.55)

    dark_tokens =
      merge(light, [
        {"--link", mix(primary, "#ffffff", 0.45)},
        {"--bg", dark_bg},
        {"--surface", mix(dark_bg, "#ffffff", 0.05)},
        {"--card", mix(dark_bg, "#ffffff", 0.08)},
        {"--text", "#e5e7eb"},
        {"--muted", "#a3adbb"},
        {"--border", mix(dark_bg, "#ffffff", 0.16)},
        {"--band-bg", mix(dark_bg, "#ffffff", 0.04)},
        {"--band-muted", "#cbd5e1"}
      ])

    %{light: light, dark: dark_tokens}
  end

  defp merge(base, over), do: Enum.map(base, fn {k, v} -> {k, List.keyfind(over, k, 0, {k, v}) |> elem(1)} end)

  def css_vars(values), do: Enum.map_join(values, ";", fn {k, v} -> "#{k}:#{v}" end)

  @doc """
  The page's colour rules: light by default, dark with the system setting, and the switch's choice (data-scheme on
  <html>) over both.
  """
  def css(theme) do
    t = tokens(theme)
    light = css_vars(t.light)
    dark = css_vars(t.dark)

    ":root{#{light};color-scheme:light}\n" <>
      "@media (prefers-color-scheme: dark){:root:not([data-scheme=\"light\"]){#{dark};color-scheme:dark}}\n" <>
      ":root[data-scheme=\"dark\"]{#{dark};color-scheme:dark}"
  end
end
