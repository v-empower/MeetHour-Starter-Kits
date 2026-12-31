# One purchase of a product: live shopping, fundraising gifts (contract › Objects › Order).
class Order < ApplicationRecord
  before_create { self.id ||= self.class.new_id("o") }

  def as_contract
    {
      "id" => id, "productId" => product_id, "productName" => product_name, "quantity" => quantity, "amount" => amount,
      "currency" => currency, "buyerName" => buyer_name, "buyerEmail" => buyer_email, "status" => status,
      "createdAt" => KitTime.iso(created_at), "paidAt" => paid_at && KitTime.iso(paid_at)
    }
  end
end
