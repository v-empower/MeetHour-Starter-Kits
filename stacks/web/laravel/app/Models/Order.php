<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * One purchase of a product (live shopping) or one gift (fundraising) (contract: Order). Only the hash of the buyer's
 * order token is kept; the Stripe Checkout Session id never leaves the server.
 *
 * @property string $id
 * @property string $product_id
 * @property string $product_name
 * @property int $quantity
 * @property int $amount minor units (cents)
 * @property string $currency
 * @property string $buyer_name
 * @property string $buyer_email
 * @property string $status unpaid|paid
 * @property string $created_at
 * @property string|null $paid_at
 * @property string $token_hash
 * @property string|null $checkout_id
 */
class Order extends Model
{
    protected $table = 'orders';

    protected $keyType = 'string';

    public $incrementing = false;

    public $timestamps = false;

    protected $guarded = [];

    protected $hidden = ['token_hash', 'checkout_id'];

    protected $casts = ['quantity' => 'integer', 'amount' => 'integer'];

    public function toPublic(): array
    {
        return [
            'id' => $this->id,
            'productId' => $this->product_id,
            'productName' => $this->product_name,
            'quantity' => $this->quantity,
            'amount' => $this->amount,
            'currency' => $this->currency,
            'buyerName' => $this->buyer_name,
            'buyerEmail' => $this->buyer_email,
            'status' => $this->status,
            'createdAt' => $this->created_at,
            'paidAt' => $this->paid_at,
        ];
    }
}
