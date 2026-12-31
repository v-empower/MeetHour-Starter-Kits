<?php

namespace App\Models;

use App\Support\Time;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * One meeting: a booked slot, a class, a webinar or a queue call (contract: Session).
 *
 * @property string $id
 * @property string $title
 * @property string $kind slot|group|webinar|queue
 * @property string $starts_at ISO-8601 UTC
 * @property int $duration_min
 * @property int $capacity
 * @property string $status scheduled|live|ended
 * @property string $created_at
 * @property string|null $meeting_id Meet Hour meeting id (never sent to browsers)
 * @property string|null $passcode
 * @property string|null $demo_expires_at
 */
class KitSession extends Model
{
    protected $table = 'sessions';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $guarded = [];

    protected $casts = ['duration_min' => 'integer', 'capacity' => 'integer'];

    public function bookings(): HasMany
    {
        return $this->hasMany(Booking::class, 'session_id');
    }

    public function startsAtMs(): int
    {
        return Time::ms($this->starts_at);
    }

    public function endsAtMs(): int
    {
        return $this->startsAtMs() + $this->duration_min * 60_000;
    }

    /** Bookings that hold a place (all but cancelled). */
    public function activeBookingCount(): int
    {
        return $this->bookings()->where('status', '!=', 'cancelled')->count();
    }

    /** What browsers and the mobile app see. */
    public function toPublic(): array
    {
        $status = $this->status === 'scheduled' && $this->endsAtMs() < Time::nowMs() ? 'ended' : $this->status;

        return [
            'id' => $this->id,
            'title' => $this->title,
            'kind' => $this->kind,
            'startsAt' => $this->starts_at,
            'durationMin' => $this->duration_min,
            'capacity' => $this->capacity,
            'seatsLeft' => max(0, $this->capacity - $this->activeBookingCount()),
            'status' => $status,
            'hasMeeting' => (bool) $this->meeting_id,
        ];
    }
}
