defmodule KitWeb.PageHTML do
  @moduledoc "The page templates (page_html/*.html.heex), ported from the Laravel stack's Blade views."
  use KitWeb, :html

  embed_templates "page_html/*"
end
