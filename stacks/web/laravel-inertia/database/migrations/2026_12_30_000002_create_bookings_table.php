<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// One guest's place in a session. token_hash is the SHA-256 of the guest's private link token (the token itself is
// only ever in the guest's link).
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('bookings', function (Blueprint $table) {
            $table->string('id', 32)->primary();
            $table->string('session_id', 32)->index();
            $table->string('name', 60);
            $table->string('email', 254)->default('');
            $table->text('notes')->nullable();
            $table->string('status', 16)->default('booked')->index();
            $table->string('created_at', 32);
            $table->string('updated_at', 32);
            $table->string('token_hash', 64);
            $table->foreign('session_id')->references('id')->on('sessions')->cascadeOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('bookings');
    }
};
