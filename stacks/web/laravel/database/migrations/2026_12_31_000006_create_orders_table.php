<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Orders (contract 1.1 › Payments › Orders): one purchase of a product (live shopping) or one gift (fundraising).
// token_hash is the SHA-256 of the buyer's order token; checkout_id is the Stripe Checkout Session (never sent out).
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('orders', function (Blueprint $table) {
            $table->string('id', 32)->primary();
            $table->string('product_id', 64);
            $table->string('product_name', 120);
            $table->unsignedTinyInteger('quantity');
            $table->unsignedInteger('amount');
            $table->string('currency', 3);
            $table->string('buyer_name', 60);
            $table->string('buyer_email', 254);
            $table->string('status', 8)->default('unpaid');
            $table->string('created_at', 32)->index();
            $table->string('paid_at', 32)->nullable();
            $table->string('token_hash', 64);
            $table->string('checkout_id', 255)->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('orders');
    }
};
