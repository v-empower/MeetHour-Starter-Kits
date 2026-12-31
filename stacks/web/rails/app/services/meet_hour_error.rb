# Meet Hour refused or could not be reached. The kit API answers 502 { error: "meethour" } in live mode (402
# { error: "plan_required", plan } when the account's plan lacks the feature, Meet Hour code 1181) and 503
# { error: "demo_unavailable" } in demo mode (the pages then explain how to use your own account).
class MeetHourError < StandardError
  # Meet Hour's code for "your plan does not include this feature" (answered with HTTP 403).
  PLAN_FEATURE_MISSING = 1181

  attr_reader :status, :reason, :body

  def initialize(message, status = 502, reason = nil, body = nil)
    super(message)
    @status = status
    @reason = reason
    @body = body
  end

  def plan_missing?
    Integer(reason.to_s, 10) == PLAN_FEATURE_MISSING
  rescue ArgumentError
    false
  end
end
