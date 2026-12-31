<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\meethour_kit\Kit\Stripe;
use Drupal\meethour_kit\Kit\Time;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests the Stripe webhook receiver.
 *
 * POST /api/webhooks/stripe: Stripe-Signature "t=<unix>,v1=<hex>" (HMAC-SHA256 of "<t>.<raw body>" with
 * STRIPE_WEBHOOK_SECRET, 300 s tolerance, constant-time compare); 400 and nothing changed when it is wrong.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class StripeWebhookTest extends KitKernelTestBase {
  private const SECRET = 'whsec_test_kit';

  /**
   * The kit's clock in this test, in seconds.
   */
  private int $now;

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    $this->env(['STRIPE_WEBHOOK_SECRET' => self::SECRET]);
    $this->now = intdiv(Time::nowMs(), 1000);
    // The 300 s window is measured from the kit's clock: no drift on a slow machine.
    $this->travelTo($this->now * 1000);
  }

  /**
   * A Stripe-Signature header for a body.
   */
  private function sig(string $body, string $secret = self::SECRET): string {
    return Stripe::signatureHeader($body, $secret, $this->now);
  }

  /**
   * Post a body to the Stripe webhook receiver.
   */
  private function deliver(string $body, ?string $signature): TestResponse {
    return $this->postJson('/api/webhooks/stripe', $body, $signature === NULL ? [] : ['Stripe-Signature' => $signature]);
  }

  /**
   * An unpaid booking; its id.
   */
  private function unpaidBooking(): string {
    $this->store()->insert('meethour_kit_sessions', ['id' => 's_pay', 'title' => 'Class', 'kind' => 'group', 'starts_at' => Time::iso(Time::nowMs() + 86_400_000), 'duration_min' => 60,
      'capacity' => 10, 'status' => 'scheduled', 'created_at' => Time::now()]);
    $this->store()->insert('meethour_kit_bookings', ['id' => 'b_pay', 'session_id' => 's_pay', 'name' => 'Jordan', 'email' => 'jordan@example.com', 'notes' => '', 'status' => 'booked',
      'created_at' => Time::now(), 'updated_at' => Time::now(), 'token_hash' => str_repeat('0', 64),
      'payment_status' => 'unpaid', 'amount' => 2500, 'currency' => 'USD', 'checkout_id' => 'cs_test_1']);

    return 'b_pay';
  }

  /**
   * A booking's payment status.
   */
  private function bookingPayment(string $id): ?string {
    return $this->store()->value('SELECT payment_status FROM {meethour_kit_bookings} WHERE id = :id', [':id' => $id]);
  }

  /**
   * A checkout.session.completed event.
   */
  private function completed(array $metadata, string $paymentStatus = 'paid'): string {
    return (string) json_encode(['id' => 'evt_1', 'type' => 'checkout.session.completed', 'data' => ['object' => [
      'id' => 'cs_test_1', 'object' => 'checkout.session', 'payment_status' => $paymentStatus, 'metadata' => $metadata,
    ]]], JSON_UNESCAPED_SLASHES);
  }

  /**
   * Refuses bad signatures and changes nothing.
   */
  public function testRefusesBadSignaturesAndChangesNothing(): void {
    $b = $this->unpaidBooking();
    $body = $this->completed(['booking_id' => $b]);
    $t = $this->now;
    $this->deliver($body, NULL)->assertStatus(400)->assertJson(['error' => 'bad_signature']);
    $this->deliver($body, 't=1,v1=bad')->assertStatus(400);
    $this->deliver($body, "t=$t,v1=" . hash_hmac('sha256', "$t.$body", 'another-secret'))->assertStatus(400);
    // Not "<t>.<body>".
    $this->deliver($body, "t=$t,v1=" . hash_hmac('sha256', $body, self::SECRET))->assertStatus(400);
    // Other bytes.
    $this->deliver($body . ' ', Stripe::signatureHeader($body, self::SECRET, $t))->assertStatus(400);
    // Too old.
    $this->deliver($body, Stripe::signatureHeader($body, self::SECRET, $t - 301))->assertStatus(400);
    // From the future.
    $this->deliver($body, Stripe::signatureHeader($body, self::SECRET, $t + 301))->assertStatus(400);
    // No timestamp.
    $this->deliver($body, 'v1=' . hash_hmac('sha256', "$t.$body", self::SECRET))->assertStatus(400);
    $this->assertSame('unpaid', $this->bookingPayment($b));

    // No secret: nothing can be checked, nothing is accepted.
    $this->env(['STRIPE_WEBHOOK_SECRET' => '']);
    $this->deliver($body, $this->sig($body, ''))->assertStatus(400);
    $this->assertSame('unpaid', $this->bookingPayment($b));
  }

  /**
   * A signed paid checkout marks the booking paid.
   */
  public function testSignedPaidCheckoutMarksTheBookingPaid(): void {
    $b = $this->unpaidBooking();
    $body = $this->completed(['booking_id' => $b]);
    $this->deliver($body, Stripe::signatureHeader($body, self::SECRET, $this->now - 299))->assertOk()->assertExactJson(['received' => TRUE]);
    $this->assertSame('paid', $this->bookingPayment($b));
    $this->assertNotNull($this->store()->value('SELECT paid_at FROM {meethour_kit_bookings} WHERE id = :id', [':id' => $b]));
  }

  /**
   * Any matching v1 signature counts and unpaid sessions change nothing.
   */
  public function testAnyMatchingV1SignatureCountsAndUnpaidSessionsChangeNothing(): void {
    $b = $this->unpaidBooking();
    $unpaid = $this->completed(['booking_id' => $b], 'unpaid');
    $this->deliver($unpaid, $this->sig($unpaid))->assertOk();
    $this->assertSame('unpaid', $this->bookingPayment($b));

    $body = $this->completed(['booking_id' => $b]);
    $t = $this->now;
    $header = "t=$t,v1=" . str_repeat('a', 64) . ',v1=' . hash_hmac('sha256', "$t.$body", self::SECRET) . ',v0=old';
    $this->deliver($body, $header)->assertOk();
    $this->assertSame('paid', $this->bookingPayment($b));
  }

  /**
   * A signed paid checkout marks the order paid.
   */
  public function testSignedPaidCheckoutMarksTheOrderPaid(): void {
    $this->store()->insert('meethour_kit_orders', ['id' => 'o_1', 'product_id' => 'p_1', 'product_name' => 'Linen apron', 'quantity' => 1, 'amount' => 3200, 'currency' => 'USD',
      'buyer_name' => 'Jordan', 'buyer_email' => 'jordan@example.com', 'status' => 'unpaid', 'created_at' => Time::now(),
      'token_hash' => str_repeat('0', 64), 'checkout_id' => 'cs_test_1']);
    $body = $this->completed(['order_id' => 'o_1']);
    $this->deliver($body, $this->sig($body))->assertOk();
    $this->assertSame('paid', $this->store()->value("SELECT status FROM {meethour_kit_orders} WHERE id = 'o_1'"));
    $this->assertNotNull($this->store()->value("SELECT paid_at FROM {meethour_kit_orders} WHERE id = 'o_1'"));
    // Other events and unknown ids are acknowledged and ignored.
    $other = (string) json_encode(['type' => 'payment_intent.created', 'data' => ['object' => []]]);
    $this->deliver($other, $this->sig($other))->assertOk()->assertExactJson(['received' => TRUE]);
    $missing = $this->completed(['order_id' => 'o_missing', 'booking_id' => 'b_missing']);
    $this->deliver($missing, $this->sig($missing))->assertOk();
  }

  /**
   * The signature check itself.
   */
  public function testTheSignatureCheckItself(): void {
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
