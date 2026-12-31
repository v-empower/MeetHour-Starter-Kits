defmodule Kit.EnvFile do
  @moduledoc """
  The kit folder's .env (next to docker-compose.yml), read the way docker compose reads it, so the same file works with
  and without Docker: KEY=value lines, values unquoted or in quotes, "#" starts a comment only at the start of a line
  or after a space (KIT_BRAND_PRIMARY=#0ea5e9 is a colour), spaces need no quotes (KIT_BRAND_NAME=Bright Dental).
  Values already set (the environment, docker compose) win.
  """

  @key ~r/^[A-Za-z_][A-Za-z0-9_.]*$/

  @doc "This app's own .env, then the kit folder's .env (only when docker-compose.yml is next to it)."
  def load_kit_env do
    root = Kit.Config.root()
    load(Path.join(root, ".env"))
    parent = Path.dirname(Path.expand(root))
    if File.regular?(Path.join(parent, "docker-compose.yml")), do: load(Path.join(parent, ".env"))
  end

  @doc "Adds the file's values that are not set yet."
  def load(path) do
    case File.read(path) do
      {:ok, contents} ->
        for {key, value} <- parse(contents), System.get_env(key) == nil, do: System.put_env(key, value)
        :ok

      _ ->
        :ok
    end
  end

  def parse(contents) do
    contents
    |> String.split(~r/\r\n|\n|\r/)
    |> Enum.reduce(%{}, fn line, acc ->
      line = String.trim(line)
      line = if String.starts_with?(line, "export "), do: String.trim_leading(String.slice(line, 7..-1//1)), else: line

      with false <- line == "" or String.starts_with?(line, "#"),
           [key, raw] <- String.split(line, "=", parts: 2),
           key = String.trim(key),
           true <- Regex.match?(@key, key) do
        Map.put(acc, key, value(String.trim_leading(raw)))
      else
        _ -> acc
      end
    end)
  end

  defp value(<<quote, rest::binary>> = raw) when quote in [?", ?'] do
    case :binary.match(rest, <<quote>>) do
      {at, _} ->
        inner = binary_part(rest, 0, at)
        if quote == ?", do: unescape(inner), else: inner

      :nomatch ->
        unquoted(raw)
    end
  end

  defp value(raw), do: unquoted(raw)

  defp unquoted(raw), do: raw |> String.replace(~r/\s+#.*$/, "") |> String.trim_trailing()

  defp unescape(inner) do
    inner
    |> String.replace("\\\\", <<0>>)
    |> String.replace("\\n", "\n")
    |> String.replace("\\\"", "\"")
    |> String.replace(<<0>>, "\\")
  end
end
