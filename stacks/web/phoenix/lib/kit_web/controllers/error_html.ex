defmodule KitWeb.ErrorHTML do
  @moduledoc "Errors Phoenix renders itself (the kit's own 404 page is PageController.not_found)."
  def render(template, _assigns), do: Phoenix.Controller.status_message_from_template(template)
end

defmodule KitWeb.ErrorJSON do
  @moduledoc "Errors Phoenix renders itself, as { error, message }."
  def render(template, _assigns) do
    %{error: "http", message: Phoenix.Controller.status_message_from_template(template)}
  end
end
