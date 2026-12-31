defmodule Kit.MixProject do
  use Mix.Project

  # The Meet Hour starter kit's web app and kit API (Phoenix). Development: mix phx.server (http://localhost:4000).
  def project do
    [
      app: :kit,
      version: "1.1.0",
      elixir: "~> 1.18",
      elixirc_paths: elixirc_paths(Mix.env()),
      start_permanent: Mix.env() == :prod,
      deps: deps(),
      releases: [kit: [include_executables_for: [:unix]]]
    ]
  end

  def application do
    [mod: {Kit.Application, []}, extra_applications: [:logger, :crypto]]
  end

  defp elixirc_paths(:test), do: ["lib", "test/support"]
  defp elixirc_paths(_), do: ["lib"]

  defp deps do
    [
      {:phoenix, "~> 1.8"},
      # HEEx templates (Phoenix.Component); the kit has no LiveViews.
      {:phoenix_live_view, "~> 1.2"},
      {:phoenix_html, "~> 4.2"},
      {:bandit, "~> 1.6"},
      {:jason, "~> 1.4"},
      # HTTPS to Meet Hour, the demo token service and Stripe.
      {:req, "~> 0.7"},
      # Time zones for KIT_TIMEZONE (slots, Meet Hour schedule dates).
      {:tz, "~> 0.28"}
    ]
  end
end
