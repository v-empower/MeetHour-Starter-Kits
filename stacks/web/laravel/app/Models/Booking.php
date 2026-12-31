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
 * @property string $payment_status none|unpaid|paid
 * @property int|null $amount minor units (cents)
 * @property string|null $currency
 * @property string|null $checkout_id Stripe Checkout Session id (never sent to browsers or apps)
 * @property string|null $paid_at
 */
class Booking extends Model
{
    protected $table = 'bookings';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $guarded = [];

    protected $hidden = ['token_hash', 'checkout_id'];

    protected $casts = ['amount' => 'integer'];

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
            'paymentStatus' => $this->payment_status ?: 'none',
            'amount' => $this->payment_status && $this->payment_status !== 'none' ? (int) $this->amount : null,
            'currency' => $this->payment_status && $this->payment_status !== 'none' ? $this->currency : null,
            'createdAt' => $this->created_at,
            'updatedAt' => $this->updated_at,
        ];
    }
}
