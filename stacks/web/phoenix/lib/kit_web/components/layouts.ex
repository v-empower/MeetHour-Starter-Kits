defmodule KitWeb.Layouts do
  @moduledoc "The page frame (layouts/root.html.heex)."
  use KitWeb, :html

  embed_templates "layouts/*"
end
