<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Paid bookings (contract 1.1 › Payments): none (the use case takes no payments), unpaid or paid, the amount in minor
// units (cents) and its currency, and the Stripe Checkout Session id (never sent to browsers or apps).
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->string('payment_status', 8)->default('none');
            $table->unsignedInteger('amount')->nullable();
            $table->string('currency', 3)->nullable();
            $table->string('checkout_id', 255)->nullable();
            $table->string('paid_at', 32)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('bookings', function (Blueprint $table) {
            $table->dropColumn(['payment_status', 'amount', 'currency', 'checkout_id', 'paid_at']);
        });
    }
};
