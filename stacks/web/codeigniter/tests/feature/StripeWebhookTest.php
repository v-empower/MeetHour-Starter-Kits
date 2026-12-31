<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Libraries\Clock;
use App\Libraries\Stripe;
use App\Models\KitStore;
use Tests\Support\KitResponse;
use Tests\Support\KitTestCase;

/**
 * POST /api/webhooks/stripe: Stripe-Signature "t=<unix>,v1=<hex>" (HMAC-SHA256 of "<t>.<raw body>" with
 * STRIPE_WEBHOOK_SECRET, 300 s tolerance, constant-time compare); 400 and nothing changed when it is wrong.
 */
final class StripeWebhookTest extends KitTestCase
{
    private const SECRET = 'whsec_test_kit';

    private int $now;

    protected function setUp(): void
    {
        parent::setUp();
        $this->env(['STRIPE_WEBHOOK_SECRET' => self::SECRET]);
        $this->now = intdiv(Clock::nowMs(), 1000);
        $this->travelTo($this->now * 1000); // the 300 s window is measured from the kit's clock: no drift on a slow machine
    }

    private function sig(string $body, string $secret = self::SECRET): string
    {
        return Stripe::signatureHeader($body, $secret, $this->now);
    }

    private function deliver(string $body, ?string $signature): KitResponse
    {
        return $this->postJson('/api/webhooks/stripe', $body, $signature === null ? [] : ['Stripe-Signature' => $signature]);
    }

    private function unpaidBooking(): string
    {
        KitStore::insert('sessions', ['id' => 's_pay', 'title' => 'Class', 'kind' => 'group', 'starts_at' => Clock::iso(Clock::nowMs() + 86_400_000), 'duration_min' => 60,
            'capacity' => 10, 'status' => 'scheduled', 'created_at' => Clock::now()]);
        KitStore::insert('bookings', ['id' => 'b_pay', 'session_id' => 's_pay', 'name' => 'Jordan', 'email' => 'jordan@example.com', 'notes' => '', 'status' => 'booked',
            'created_at' => Clock::now(), 'updated_at' => Clock::now(), 'token_hash' => str_repeat('0', 64),
            'payment_status' => 'unpaid', 'amount' => 2500, 'currency' => 'USD', 'checkout_id' => 'cs_test_1']);

        return 'b_pay';
    }

    private static function bookingPayment(string $id): ?string
    {
        return KitStore::value('SELECT payment_status FROM bookings WHERE id = ?', [$id]);
    }

    private function completed(array $metadata, string $paymentStatus = 'paid'): string
    {
        return (string) json_encode(['id' => 'evt_1', 'type' => 'checkout.session.completed', 'data' => ['object' => [
            'id' => 'cs_test_1', 'object' => 'checkout.session', 'payment_status' => $paymentStatus, 'metadata' => $metadata,
        ]]], JSON_UNESCAPED_SLASHES);
    }

    public function test_refuses_bad_signatures_and_changes_nothing(): void
    {
        $b = $this->unpaidBooking();
        $body = $this->completed(['booking_id' => $b]);
        $t = $this->now;
        $this->deliver($body, null)->assertStatus(400)->assertJson(['error' => 'bad_signature']);
        $this->deliver($body, 't=1,v1=bad')->assertStatus(400);
        $this->deliver($body, "t=$t,v1=" . hash_hmac('sha256', "$t.$body", 'another-secret'))->assertStatus(400);
        $this->deliver($body, "t=$t,v1=" . hash_hmac('sha256', $body, self::SECRET))->assertStatus(400); // not "<t>.<body>"
        $this->deliver($body . ' ', Stripe::signatureHeader($body, self::SECRET, $t))->assertStatus(400); // other bytes
        $this->deliver($body, Stripe::signatureHeader($body, self::SECRET, $t - 301))->assertStatus(400); // too old
        $this->deliver($body, Stripe::signatureHeader($body, self::SECRET, $t + 301))->assertStatus(400); // from the future
        $this->deliver($body, 'v1=' . hash_hmac('sha256', "$t.$body", self::SECRET))->assertStatus(400); // no timestamp
        $this->assertSame('unpaid', self::bookingPayment($b));

        $this->env(['STRIPE_WEBHOOK_SECRET' => '']); // no secret: nothing can be checked, nothing is accepted
        $this->deliver($body, $this->sig($body, ''))->assertStatus(400);
        $this->assertSame('unpaid', self::bookingPayment($b));
    }

    public function test_a_signed_paid_checkout_marks_the_booking_paid(): void
    {
        $b = $this->unpaidBooking();
        $body = $this->completed(['booking_id' => $b]);
        $this->deliver($body, Stripe::signatureHeader($body, self::SECRET, $this->now - 299))->assertOk()->assertExactJson(['received' => true]);
        $this->assertSame('paid', self::bookingPayment($b));
        $this->assertNotNull(KitStore::value('SELECT paid_at FROM bookings WHERE id = ?', [$b]));
    }

    public function test_any_matching_v1_signature_counts_and_unpaid_sessions_change_nothing(): void
    {
        $b = $this->unpaidBooking();
        $unpaid = $this->completed(['booking_id' => $b], 'unpaid');
        $this->deliver($unpaid, $this->sig($unpaid))->assertOk();
        $this->assertSame('unpaid', self::bookingPayment($b));

        $body = $this->completed(['booking_id' => $b]);
        $t = $this->now;
        $header = "t=$t,v1=" . str_repeat('a', 64) . ',v1=' . hash_hmac('sha256', "$t.$body", self::SECRET) . ',v0=old';
        $this->deliver($body, $header)->assertOk();
        $this->assertSame('paid', self::bookingPayment($b));
    }

    public function test_a_signed_paid_checkout_marks_the_order_paid(): void
    {
        KitStore::insert('orders', ['id' => 'o_1', 'product_id' => 'p_1', 'product_name' => 'Linen apron', 'quantity' => 1, 'amount' => 3200, 'currency' => 'USD',
            'buyer_name' => 'Jordan', 'buyer_email' => 'jordan@example.com', 'status' => 'unpaid', 'created_at' => Clock::now(),
            'token_hash' => str_repeat('0', 64), 'checkout_id' => 'cs_test_1']);
        $body = $this->completed(['order_id' => 'o_1']);
        $this->deliver($body, $this->sig($body))->assertOk();
        $this->assertSame('paid', KitStore::value("SELECT status FROM orders WHERE id = 'o_1'"));
        $this->assertNotNull(KitStore::value("SELECT paid_at FROM orders WHERE id = 'o_1'"));
        // Other events and unknown ids are acknowledged and ignored.
        $other = (string) json_encode(['type' => 'payment_intent.created', 'data' => ['object' => []]]);
        $this->deliver($other, $this->sig($other))->assertOk()->assertExactJson(['received' => true]);
        $missing = $this->completed(['order_id' => 'o_missing', 'booking_id' => 'b_missing']);
        $this->deliver($missing, $this->sig($missing))->assertOk();
    }

    public function test_the_signature_check_itself(): void
    {
        $body = '{"type":"checkout.session.completed"}';
        $t = 1767088800;
        $v1 = hash_hmac('sha256', "$t.$body", 's');
        $this->assertTrue(Stripe::verifySignature($body, "t=$t,v1=$v1", 's', $t));
        $this->assertTrue(Stripe::verifySignature($body, "t=$t, v1=" . strtoupper($v1), 's', $t + 300));
        $this->assertFalse(Stripe::verifySignature($body, "t=$t,v1=$v1", 's', $t + 301));
        $this->assertFalse(Stripe::verifySignature($body, "t=$t,v1=$v1", 'S', $t));
        $this->assertFalse(Stripe::verifySignature($body, "t=$t,v1=", 's', $t));
        $this->assertFalse(Stripe::verifySignature($body, "t=abc,v1=$v1", 's', $t));
        $this->assertFalse(Stripe::verifySignature($body, '', 's', $t));
        $this->assertFalse(Stripe::verifySignature($body, "t=$t,v1=$v1", '', $t));
    }
}
