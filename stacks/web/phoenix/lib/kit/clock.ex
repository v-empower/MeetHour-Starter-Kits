defmodule Kit.Clock do
  @moduledoc """
  Instants as milliseconds since the epoch, written as ISO-8601 UTC with milliseconds (2026-12-30T10:00:00.000Z), the
  format every kit backend answers with. Tests set `:kit, :now_ms` to travel in time.
  """

  @input ~r/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?$/i

  def now_ms, do: Application.get_env(:kit, :now_ms) || System.system_time(:millisecond)

  def iso(ms) do
    ms |> DateTime.from_unix!(:millisecond) |> DateTime.to_iso8601()
  end

  def now, do: iso(now_ms())

  def zone?(tz), do: match?({:ok, _}, DateTime.now(tz))

  @doc "The wall-clock time of an instant in a time zone."
  def local(ms, tz), do: ms |> DateTime.from_unix!(:millisecond) |> DateTime.shift_zone!(tz)

  @doc "A wall-clock time in a time zone (\"2026-12-30\", 9, 30, \"Europe/Berlin\") as milliseconds."
  def zoned(date, hour, minute, tz) do
    with {:ok, d} <- Date.from_iso8601(date), {:ok, t} <- Time.new(hour, minute, 0) do
      case DateTime.new(d, t, tz) do
        {:ok, dt} -> DateTime.to_unix(dt, :millisecond)
        {:ambiguous, first, _} -> DateTime.to_unix(first, :millisecond)
        {:gap, _, just_after} -> DateTime.to_unix(just_after, :millisecond)
        {:error, _} -> nil
      end
    else
      _ -> nil
    end
  end

  @doc "A stored ISO time back to milliseconds."
  def ms(value), do: parse(value) || raise(ArgumentError, "Not an ISO-8601 time: #{inspect(value)}")

  @doc "An ISO-8601 time from a request, as milliseconds; nil when it is not one."
  def parse(value) when is_binary(value) do
    case Regex.run(@input, String.trim(value), capture: :all_but_first) do
      nil -> nil
      parts -> from_parts(parts ++ List.duplicate("", 8 - length(parts)))
    end
  end

  def parse(_), do: nil

  defp from_parts([y, mo, d, h, mi, s, frac, zone]) do
    micro = (frac <> "000000") |> String.slice(0, 6) |> String.to_integer()

    with {:ok, date} <- Date.new(int(y), int(mo), int(d)),
         {:ok, time} <- Time.new(int(h), int(mi), int(s), {micro, 6}),
         {:ok, dt} <- DateTime.new(date, time, "Etc/UTC") do
      DateTime.to_unix(dt, :millisecond) - offset_ms(zone)
    else
      _ -> nil
    end
  end

  defp int(""), do: 0
  defp int(v), do: String.to_integer(v)

  defp offset_ms(zone) when zone in ["", "Z", "z"], do: 0

  defp offset_ms(<<sign, rest::binary>>) do
    digits = String.replace(rest, ":", "")
    minutes = String.to_integer(String.slice(digits, 0, 2)) * 60 + String.to_integer(String.slice(digits, 2, 2))
    if sign == ?+, do: minutes * 60_000, else: -minutes * 60_000
  end
end
