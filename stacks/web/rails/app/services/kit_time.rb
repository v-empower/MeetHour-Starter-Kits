# Times as every kit backend writes them: ISO-8601 UTC with milliseconds (2026-12-30T10:00:00.000Z). Wall-clock times
# in the kit's time zone (KIT_TIMEZONE) for slots and Meet Hour's schedule calls. Tests travel in time with travel_to.
module KitTime
  INPUT = /\A(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?\z/i

  module_function

  def now
    Time.now.utc
  end

  def iso(time)
    time.utc.strftime("%Y-%m-%dT%H:%M:%S.%LZ")
  end

  # The wall-clock time of an instant in a time zone.
  def local(time, zone)
    time.in_time_zone(zone)
  end

  # A wall-clock time in a time zone ("2026-12-30", 9, 30, "Europe/Berlin") as a UTC time.
  def zoned(date, hour, minute, zone)
    y, m, d = date.split("-").map(&:to_i)
    ActiveSupport::TimeZone[zone].local(y, m, d, hour, minute).utc
  end

  # An ISO-8601 time from a request as a UTC time; nil when it is not one.
  def parse(value)
    return nil unless value.is_a?(String)
    m = INPUT.match(value.strip)
    return nil unless m
    y, mo, d, h, mi, s, frac, zone = m.captures
    offset = if zone.nil? || zone.casecmp?("Z") then "+00:00"
    else
      digits = zone[1..].delete(":")
      "#{zone[0]}#{digits[0, 2]}:#{digits[2, 2]}"
    end
    return nil unless Date.valid_date?(y.to_i, mo.to_i, d.to_i) && h.to_i < 24 && mi.to_i < 60 && s.to_i < 60
    seconds = s.to_i + Rational((frac || "0").ljust(6, "0")[0, 6].to_i, 1_000_000)
    Time.new(y.to_i, mo.to_i, d.to_i, h.to_i, mi.to_i, seconds, offset).utc
  rescue ArgumentError
    nil
  end
end
