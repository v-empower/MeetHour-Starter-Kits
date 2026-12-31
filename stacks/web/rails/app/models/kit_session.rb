# One meeting: a booked slot, a class, a webinar or a queue call (contract › Objects › Session). The Meet Hour meeting
# id and passcode stay on the server.
class KitSession < ApplicationRecord
  KINDS = %w[slot group webinar queue].freeze

  has_many :bookings, foreign_key: :session_id, inverse_of: :session, dependent: :delete_all

  before_create { self.id ||= self.class.new_id("s") }

  def ends_at
    starts_at + duration_min.minutes
  end

  # Bookings that hold a place (everything but cancelled).
  def active_count
    bookings.where.not(status: "cancelled").count
  end

  def as_contract
    {
      "id" => id, "title" => title, "kind" => kind, "startsAt" => KitTime.iso(starts_at), "durationMin" => duration_min,
      "capacity" => capacity, "seatsLeft" => [ 0, capacity - active_count ].max,
      "status" => status == "scheduled" && ends_at < KitTime.now ? "ended" : status,
      "hasMeeting" => meeting_id.present?
    }
  end
end
