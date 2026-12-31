defmodule Kit.Store do
  @moduledoc """
  The kit's data in one JSON file, data/kit.json (KIT_STORE_PATH moves it; /app/data is a volume in Docker). No
  database server and no ORM: swap it for your own database when the kit grows.

      %{"sessions" => [...], "bookings" => [...], "orders" => [...], "events" => [...], "settings" => %{}, "seq" => 0}

  Rows are maps with the field names of the other kit stacks' tables (sessions.starts_at, bookings.token_hash ...).
  Every change runs inside this one process (`transaction/1`), so a check and its write (a free slot, seats left)
  happen together: two requests cannot both take the last place. Each change is written to the file at once (a new
  file renamed over the old one).
  """
  use GenServer

  @empty %{"sessions" => [], "bookings" => [], "orders" => [], "events" => [], "settings" => %{}, "seq" => 0}

  def start_link(_), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)

  def path do
    case String.trim(System.get_env("KIT_STORE_PATH") || "") do
      "" -> Path.join([Kit.Config.root(), "data", "kit.json"])
      own -> own
    end
  end

  @doc "The data as it is now."
  def all, do: call(:all)

  @doc """
  Runs `fun.(data)` alone: it returns `{result, new_data}`, and new data is written to the file. An exception in `fun`
  changes nothing and is raised in the caller.
  """
  def transaction(fun), do: call({:transaction, fun})

  @doc "Change the data and return the new data."
  def update(fun), do: transaction(fn data -> data |> fun.() |> then(&{&1, &1}) end)

  defp call(message) do
    case GenServer.call(__MODULE__, {path(), message}, 30_000) do
      {:raise, error, stack} -> reraise error, stack
      {:ok, result} -> result
    end
  end

  # ---- Rows ----------------------------------------------------------------------------------------------------------

  def get(table, id), do: Enum.find(all()[table], &(&1["id"] == id))
  def find(data, table, id), do: Enum.find(data[table], &(&1["id"] == id))

  def put(data, table, row), do: Map.update!(data, table, &(&1 ++ [row]))

  def change(data, table, id, values) do
    Map.update!(data, table, fn rows -> Enum.map(rows, &if(&1["id"] == id, do: Map.merge(&1, values), else: &1)) end)
  end

  def setting(key), do: get_in(all(), ["settings", key])
  def set_setting(key, value), do: update(&put_in(&1, ["settings", key], value))
  def forget_setting(key), do: update(&Map.update!(&1, "settings", fn s -> Map.delete(s, key) end))

  # ---- The process ---------------------------------------------------------------------------------------------------

  @impl true
  def init(_), do: {:ok, nil}

  @impl true
  def handle_call({path, message}, _from, state) do
    data = if state && state.path == path, do: state.data, else: load(path)

    {reply, data} =
      try do
        case message do
          :all ->
            {{:ok, data}, data}

          {:transaction, fun} ->
            {result, %{} = new_data} = fun.(data)
            if new_data != data, do: save(path, new_data)
            {{:ok, result}, new_data}
        end
      rescue
        e -> {{:raise, e, __STACKTRACE__}, data}
      end

    {:reply, reply, %{path: path, data: data}}
  end

  defp load(path) do
    with {:ok, raw} <- File.read(path), {:ok, %{} = data} <- Jason.decode(raw) do
      Map.merge(@empty, data)
    else
      _ -> @empty
    end
  end

  defp save(path, data) do
    File.mkdir_p!(Path.dirname(path))
    tmp = path <> ".tmp"
    File.write!(tmp, Jason.encode_to_iodata!(data))
    File.rename!(tmp, path)
  end
end
