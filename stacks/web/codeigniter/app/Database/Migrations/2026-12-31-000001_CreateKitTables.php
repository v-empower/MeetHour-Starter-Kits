<?php

declare(strict_types=1);

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * The kit's tables (php spark migrate): sessions (one meeting each), bookings, orders (live shopping, fundraising),
 * webhook_events (the latest 200 from Meet Hour) and settings (small JSON values by key). Times are ISO-8601 UTC text,
 * amounts integers in minor units (cents).
 */
class CreateKitTables extends Migration
{
    public function up(): void
    {
        $this->forge->addField([
            'id'              => ['type' => 'TEXT'],
            'title'           => ['type' => 'TEXT'],
            'kind'            => ['type' => 'TEXT'],                              // slot | group | webinar | queue
            'starts_at'       => ['type' => 'TEXT'],                              // ISO-8601 UTC
            'duration_min'    => ['type' => 'INTEGER'],
            'capacity'        => ['type' => 'INTEGER'],
            'status'          => ['type' => 'TEXT', 'default' => 'scheduled'],   // scheduled | live | ended
            'created_at'      => ['type' => 'TEXT'],
            'meeting_id'      => ['type' => 'TEXT', 'null' => true],             // the Meet Hour meeting (never sent to browsers)
            'passcode'        => ['type' => 'TEXT', 'null' => true],
            'demo_expires_at' => ['type' => 'TEXT', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey('starts_at');
        $this->forge->addKey('meeting_id');
        $this->forge->createTable('sessions', true);

        $this->forge->addField([
            'id'             => ['type' => 'TEXT'],
            'session_id'     => ['type' => 'TEXT'],
            'name'           => ['type' => 'TEXT'],
            'email'          => ['type' => 'TEXT', 'default' => ''],
            'notes'          => ['type' => 'TEXT', 'default' => ''],
            'status'         => ['type' => 'TEXT', 'default' => 'booked'],       // booked | waiting | admitted | joined | left | cancelled
            'created_at'     => ['type' => 'TEXT'],
            'updated_at'     => ['type' => 'TEXT'],
            'token_hash'     => ['type' => 'TEXT'],                              // SHA-256 of the guest's private link token
            'payment_status' => ['type' => 'TEXT', 'default' => 'none'],         // none | unpaid | paid
            'amount'         => ['type' => 'INTEGER', 'null' => true],           // minor units (cents)
            'currency'       => ['type' => 'TEXT', 'null' => true],
            'checkout_id'    => ['type' => 'TEXT', 'null' => true],              // Stripe Checkout Session (never sent out)
            'paid_at'        => ['type' => 'TEXT', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey('session_id');
        $this->forge->addKey('status');
        $this->forge->addForeignKey('session_id', 'sessions', 'id', '', 'CASCADE');
        $this->forge->createTable('bookings', true);

        $this->forge->addField([
            'id'           => ['type' => 'TEXT'],
            'product_id'   => ['type' => 'TEXT'],
            'product_name' => ['type' => 'TEXT'],
            'quantity'     => ['type' => 'INTEGER'],
            'amount'       => ['type' => 'INTEGER'],
            'currency'     => ['type' => 'TEXT'],
            'buyer_name'   => ['type' => 'TEXT'],
            'buyer_email'  => ['type' => 'TEXT'],
            'status'       => ['type' => 'TEXT', 'default' => 'unpaid'],         // unpaid | paid
            'created_at'   => ['type' => 'TEXT'],
            'paid_at'      => ['type' => 'TEXT', 'null' => true],
            'token_hash'   => ['type' => 'TEXT'],
            'checkout_id'  => ['type' => 'TEXT', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey('created_at');
        $this->forge->createTable('orders', true);

        $this->forge->addField([
            'seq'         => ['type' => 'INTEGER', 'auto_increment' => true],
            'event_id'    => ['type' => 'TEXT'],
            'type'        => ['type' => 'TEXT'],
            'meeting_id'  => ['type' => 'TEXT', 'default' => ''],
            'received_at' => ['type' => 'TEXT'],
            'verified'    => ['type' => 'INTEGER', 'default' => 1],
            'data'        => ['type' => 'TEXT', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('seq');
        $this->forge->createTable('webhook_events', true);

        $this->forge->addField([
            'key'   => ['type' => 'TEXT'],
            'value' => ['type' => 'TEXT', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('key');
        $this->forge->createTable('settings', true);
    }

    public function down(): void
    {
        foreach (['settings', 'webhook_events', 'orders', 'bookings', 'sessions'] as $table) {
            $this->forge->dropTable($table, true);
        }
    }
}
