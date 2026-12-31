defmodule KitWeb do
  @moduledoc """
  The web side: `use KitWeb, :controller` and `use KitWeb, :html` (HEEx templates with Phoenix.Component).
  """

  def static_paths, do: ~w(css js themes favicon.ico robots.txt)

  def controller do
    quote do
      use Phoenix.Controller, formats: [:html, :json]
      import Plug.Conn
    end
  end

  def html do
    quote do
      use Phoenix.Component
      import Phoenix.HTML, only: [raw: 1]
      import KitWeb.Helpers
    end
  end

  defmacro __using__(which) when is_atom(which), do: apply(__MODULE__, which, [])
end
