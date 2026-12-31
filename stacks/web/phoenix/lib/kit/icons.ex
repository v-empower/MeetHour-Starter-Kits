defmodule Kit.Icons do
  @moduledoc """
  Feather icons, the set the Meet Hour dashboard themes name (theme icon, featureIcons, videoFeatureIcons).
  priv/feather.json is feather-icons 4.29.2 (MIT licence, https://feathericons.com).
  """

  defp icons do
    case :persistent_term.get(:kit_feather, nil) do
      nil ->
        icons = Application.app_dir(:kit, "priv/feather.json") |> File.read!() |> Jason.decode!()
        :persistent_term.put(:kit_feather, icons)
        icons

      icons ->
        icons
    end
  end

  @doc "The icon as inline SVG markup (safe HTML)."
  def svg(name, size \\ 22, label \\ nil) do
    icons = icons()
    key = if Map.has_key?(icons, name), do: name, else: "circle"
    esc = &(&1 |> Phoenix.HTML.html_escape() |> Phoenix.HTML.safe_to_string())

    a11y =
      if label,
        do: ~s(aria-hidden="false" focusable="false" role="img" aria-label="#{esc.(label)}"),
        else: ~s(aria-hidden="true" focusable="false")

    Phoenix.HTML.raw(
      ~s(<span style="display:inline-flex;line-height:0"><svg xmlns="http://www.w3.org/2000/svg" width="#{size}" ) <>
        ~s(height="#{size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ) <>
        ~s(stroke-linecap="round" stroke-linejoin="round" class="feather feather-#{esc.(key)}" #{a11y}>) <>
        icons[key] <> "</svg></span>"
    )
  end

  @doc "The same markup as a string (page data for the scripts)."
  def svg_string(name, size \\ 22), do: name |> svg(size) |> Phoenix.HTML.safe_to_string()
end
