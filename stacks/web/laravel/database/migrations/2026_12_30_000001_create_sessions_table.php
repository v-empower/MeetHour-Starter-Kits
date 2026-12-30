<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// The kit's sessions: one meeting each (a booked slot, a class, a webinar, a queue call). Times are ISO-8601 UTC.
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sessions', function (Blueprint $table) {
            $table->string('id', 32)->primary();
            $table->string('title', 160);
            $table->string('kind', 16);
            $table->string('starts_at', 32)->index();
            $table->unsignedInteger('duration_min');
            $table->unsignedInteger('capacity');
            $table->string('status', 16)->default('scheduled');
            $table->string('created_at', 32);
            // Meet Hour meeting (live: Schedule Meeting / webinar; demo: the demo token's meeting). Never sent to browsers.
            $table->string('meeting_id', 128)->nullable()->index();
            $table->string('passcode', 64)->nullable();
            $table->string('demo_expires_at', 32)->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sessions');
    }
};
