# A webhook Meet Hour sent (contract › Objects › WebhookEvent); stored only after its signature checked out.
class WebhookEvent < ApplicationRecord
  KEEP = 200

  def as_contract
    {
      "id" => event_id, "type" => event_type, "meetingId" => meeting_id, "receivedAt" => KitTime.iso(received_at),
      "verified" => verified, "data" => data
    }
  end
end
