<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One guest's place in a session (contract: Booking). Only the hash of the guest's private link token is kept.
 *
 * @property string $id
 * @property string $session_id
 * @property string $name
 * @property string $email
 * @property string $notes
 * @property string $status booked|waiting|admitted|joined|left|cancelled
 * @property string $created_at
 * @property string $updated_at
 * @property string $token_hash
 */
class Booking extends Model
{
    protected $table = 'bookings';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $guarded = [];

    protected $hidden = ['token_hash'];

    public function session(): BelongsTo
    {
        return $this->belongsTo(KitSession::class, 'session_id');
    }

    public function isActive(): bool
    {
        return $this->status !== 'cancelled';
    }

    public function toPublic(): array
    {
        return [
            'id' => $this->id,
            'sessionId' => $this->session_id,
            'name' => $this->name,
            'email' => $this->email,
            'notes' => (string) $this->notes,
            'status' => $this->status,
            'createdAt' => $this->created_at,
            'updatedAt' => $this->updated_at,
        ];
    }
}
