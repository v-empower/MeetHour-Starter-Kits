# One guest's place in a session (contract › Objects › Booking). Only the hash of the guest's private token is kept.
class Booking < ApplicationRecord
  belongs_to :session, class_name: "KitSession", inverse_of: :bookings

  before_create { self.id ||= self.class.new_id("b") }

  # Bookings of use cases without payments have paymentStatus "none" and no amount or currency.
  def as_contract
    paid = payment_status.present? && payment_status != "none"
    {
      "id" => id, "sessionId" => session_id, "name" => name, "email" => email, "notes" => notes.to_s,
      "status" => status, "paymentStatus" => payment_status.presence || "none",
      "amount" => paid ? amount.to_i : nil, "currency" => paid ? currency : nil,
      "createdAt" => KitTime.iso(created_at), "updatedAt" => KitTime.iso(updated_at)
    }
  end
end
