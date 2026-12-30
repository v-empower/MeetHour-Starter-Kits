<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Webhooks received from Meet Hour (only after their signature was checked). The latest 200 are kept.
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('webhook_events', function (Blueprint $table) {
            $table->id('seq');
            $table->string('event_id', 128);
            $table->string('type', 64);
            $table->string('meeting_id', 128)->default('');
            $table->string('received_at', 32);
            $table->boolean('verified')->default(true);
            $table->text('data')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('webhook_events');
    }
};
