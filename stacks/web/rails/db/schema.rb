# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[8.1].define(version: 2026_12_31_000001) do
  create_table "bookings", id: :string, force: :cascade do |t|
    t.string "session_id", null: false
    t.string "name", null: false
    t.string "email", null: false
    t.string "notes", default: "", null: false
    t.string "status", null: false
    t.string "token_hash", null: false
    t.string "payment_status", default: "none", null: false
    t.integer "amount"
    t.string "currency"
    t.string "checkout_id"
    t.datetime "paid_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["session_id"], name: "index_bookings_on_session_id"
    t.index ["status"], name: "index_bookings_on_status"
  end

  create_table "kit_sessions", id: :string, force: :cascade do |t|
    t.string "title", null: false
    t.string "kind", null: false
    t.datetime "starts_at", null: false
    t.integer "duration_min", null: false
    t.integer "capacity", null: false
    t.string "status", null: false
    t.string "meeting_id"
    t.string "passcode"
    t.datetime "demo_expires_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["meeting_id"], name: "index_kit_sessions_on_meeting_id"
    t.index ["starts_at"], name: "index_kit_sessions_on_starts_at"
  end

  create_table "orders", id: :string, force: :cascade do |t|
    t.string "product_id", null: false
    t.string "product_name", null: false
    t.integer "quantity", null: false
    t.integer "amount", null: false
    t.string "currency", null: false
    t.string "buyer_name", null: false
    t.string "buyer_email", null: false
    t.string "status", null: false
    t.string "token_hash", null: false
    t.string "checkout_id"
    t.datetime "paid_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["created_at"], name: "index_orders_on_created_at"
  end

  create_table "settings", force: :cascade do |t|
    t.string "name", null: false
    t.json "value"
    t.index ["name"], name: "index_settings_on_name", unique: true
  end

  create_table "webhook_events", force: :cascade do |t|
    t.string "event_id", null: false
    t.string "event_type", null: false
    t.string "meeting_id", default: "", null: false
    t.datetime "received_at", null: false
    t.boolean "verified", null: false
    t.json "data"
  end

  add_foreign_key "bookings", "kit_sessions", column: "session_id", on_delete: :cascade
end
