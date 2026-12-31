defmodule KitWeb.Helpers do
  @moduledoc "Helpers for the templates: texts, icons, prices, asset links and the page data for the scripts."

  # Currencies without minor units (Stripe's zero-decimal currencies) and the symbols the shop writes prices with.
  @zero_decimal ~w(BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF)
  @symbols %{
    "USD" => "$",
    "EUR" => "€",
    "GBP" => "£",
    "INR" => "₹",
    "JPY" => "¥",
    "AUD" => "A$",
    "CAD" => "CA$",
    "NZD" => "NZ$",
    "SGD" => "S$",
    "HKD" => "HK$",
    "BRL" => "R$",
    "MXN" => "MX$"
  }

  defdelegate fill(text), to: Kit.Config
  defdelegate icon(name), to: Kit.Icons, as: :svg
  defdelegate icon(name, size), to: Kit.Icons, as: :svg

  @doc "An amount in minor units (cents) as text (\"$32.00\", \"¥500\", \"12.00 CHF\"). The page scripts format the rest."
  def money(amount, currency) do
    c = String.upcase(currency)

    n =
      if c in @zero_decimal,
        do: group(Integer.to_string(amount)),
        else:
          :erlang.float_to_binary(amount / 100, decimals: 2)
          |> String.split(".")
          |> then(fn [i, f] -> group(i) <> "." <> f end)

    case @symbols[c] do
      nil -> "#{n} #{c}"
      symbol -> symbol <> n
    end
  end

  defp group("-" <> digits), do: "-" <> group(digits)

  defp group(digits) do
    digits
    |> String.reverse()
    |> String.graphemes()
    |> Enum.chunk_every(3)
    |> Enum.map_join(",", &Enum.join/1)
    |> String.reverse()
  end

  @doc "Root-relative URL of a file in priv/static, with its modification time so browsers fetch a changed file again."
  def asset(path) do
    path = String.trim_leading(path, "/")

    case File.stat(Application.app_dir(:kit, Path.join("priv/static", path)), time: :posix) do
      {:ok, %{mtime: mtime}} -> "/#{path}?v=#{mtime}"
      _ -> "/" <> path
    end
  end

  @doc """
  Data for the page scripts as JSON that is safe inside <script>: <, > and & are written as \\u escapes (they only
  occur inside JSON strings), so no text can close the element.
  """
  def page_json(data) do
    data
    |> Jason.encode!(escape: :javascript_safe)
    |> String.replace("<", "\\u003c")
    |> String.replace(">", "\\u003e")
    |> String.replace("&", "\\u0026")
    |> Phoenix.HTML.raw()
  end
end
