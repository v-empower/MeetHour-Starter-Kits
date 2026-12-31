# A kit API answer that is not a success: an HTTP status and { error: "<code>", message: "<human text>" }; some codes
# carry more fields (too_early: startsAt). The kit API controllers turn it into JSON.
class KitError < StandardError
  attr_reader :code, :status, :extra

  def initialize(code, message, status = 400, extra = {})
    super(message)
    @code = code
    @status = status
    @extra = extra
  end

  def as_contract
    { "error" => code, "message" => message }.merge(extra)
  end
end
