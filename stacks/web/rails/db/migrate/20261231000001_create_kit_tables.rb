# The kit's data: sessions (one meeting each), bookings (a guest's place in a session), orders (products bought),
# the Meet Hour webhook events and a few settings (the demo data stamp, the host's Meeting settings).
class CreateKitTables < ActiveRecord::Migration[8.1]
  def change
    create_table :kit_sessions, id: :string do |t|
      t.string :title, null: false
      t.string :kind, null: false                 # slot | group | webinar | queue
      t.datetime :starts_at, null: false
      t.integer :duration_min, null: false
      t.integer :capacity, null: false
      t.string :status, null: false               # scheduled | live | ended
      t.string :meeting_id                        # the Meet Hour meeting (never sent to browsers)
      t.string :passcode
      t.datetime :demo_expires_at                 # demo mode: when the demo meeting ends
      t.timestamps
      t.index :starts_at
      t.index :meeting_id
    end

    create_table :bookings, id: :string do |t|
      t.references :session, type: :string, null: false, foreign_key: { to_table: :kit_sessions, on_delete: :cascade }
      t.string :name, null: false
      t.string :email, null: false
      t.string :notes, null: false, default: ""
      t.string :status, null: false               # booked | waiting | admitted | joined | left | cancelled
      t.string :token_hash, null: false           # SHA-256 of the guest's private token (the token is never kept)
      t.string :payment_status, null: false, default: "none" # none | unpaid | paid
      t.integer :amount                           # minor units (cents)
      t.string :currency
      t.string :checkout_id                       # Stripe Checkout Session (never sent to browsers or apps)
      t.datetime :paid_at
      t.timestamps
      t.index :status
    end

    create_table :orders, id: :string do |t|
      t.string :product_id, null: false
      t.string :product_name, null: false
      t.integer :quantity, null: false
      t.integer :amount, null: false              # minor units (cents)
      t.string :currency, null: false
      t.string :buyer_name, null: false
      t.string :buyer_email, null: false
      t.string :status, null: false               # unpaid | paid
      t.string :token_hash, null: false           # SHA-256 of the buyer's order token
      t.string :checkout_id
      t.datetime :paid_at
      t.timestamps
      t.index :created_at
    end

    create_table :webhook_events do |t|
      t.string :event_id, null: false
      t.string :event_type, null: false
      t.string :meeting_id, null: false, default: ""
      t.datetime :received_at, null: false
      t.boolean :verified, null: false
      t.json :data
    end

    create_table :settings do |t|
      t.string :name, null: false, index: { unique: true }
      t.json :value
    end
  end
end
