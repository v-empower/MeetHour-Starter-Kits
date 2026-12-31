defmodule Kit.Error do
  @moduledoc """
  A kit API answer that is not a success: an HTTP status plus `{ error: "<code>", message: "<human text>" }`; some codes
  carry more fields (too_early: startsAt). The controllers turn it into JSON (KitWeb.Api).
  """
  defexception [:code, :message, status: 400, extra: %{}]

  def new(code, message, status \\ 400, extra \\ %{}),
    do: %__MODULE__{code: code, message: message, status: status, extra: extra}
end

defmodule Kit.MeetHourError do
  @moduledoc """
  Meet Hour refused or could not be reached. The kit API answers 502 { error: "meethour" } in live mode (402
  { error: "plan_required", plan } when the account's plan lacks the feature, Meet Hour code 1181) and 503
  { error: "demo_unavailable" } in demo mode (the pages then explain how to use your own account).
  """
  defexception [:message, status: 502, reason: nil, body: nil]

  # Meet Hour's code for "your plan does not include this feature" (answered with HTTP 403).
  @plan_feature_missing 1181

  def plan_missing?(%__MODULE__{reason: reason}), do: to_string(reason || "") == to_string(@plan_feature_missing)
end
