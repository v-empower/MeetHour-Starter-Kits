defmodule Kit.Application do
  @moduledoc """
  Starts the kit: the kit folder's .env (without Docker), the store (a JSON file), and the web endpoint.
  """
  use Application

  @impl true
  def start(_type, _args) do
    if Application.get_env(:kit, :env_files, true), do: Kit.EnvFile.load_kit_env()

    # Small in-memory tables: the Meet Hour access token and host sign-in tries.
    :ets.new(:kit_cache, [:named_table, :public, :set, read_concurrency: true])

    children = [Kit.Store, KitWeb.Endpoint]
    Supervisor.start_link(children, strategy: :one_for_one, name: Kit.Supervisor)
  end

  @impl true
  def config_change(changed, _new, removed) do
    KitWeb.Endpoint.config_change(changed, removed)
    :ok
  end
end
