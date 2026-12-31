<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\meethour_kit\Kit\Stripe;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests paid bookings: test payments and Stripe Checkout.
 *
 * Paid bookings (contract 1.1 › Payments): test payments, Stripe Checkout (HTTP faked), 402 until paid.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class PaymentsTest extends KitKernelTestBase {

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    $this->useCase('paid-sessions');
  }

  /**
   * A booking on the first class of the timetable. */
  private function book(): array {
    $session = $this->getJson('/api/kit/sessions')->json('sessions.0');

    return $this->postJson('/api/kit/bookings', ['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'sessionId' => $session['id']])->assertStatus(201)->json();
  }

  /**
   * Payments with Stripe (test keys).
   */
  private function stripeMode(): void {
    $this->env(['STRIPE_SECRET_KEY' => 'sk_test_kit', 'STRIPE_WEBHOOK_SECRET' => 'whsec_kit']);
  }

  /**
   * The form fields of the last POST to Stripe Checkout (and its headers checked). */
  private function stripeForm(): array {
    $request = $this->http->lastRequest('api.stripe.com/v1/checkout/sessions', 'POST');
    $this->assertNotNull($request, 'no Stripe Checkout request');
    $this->assertSame('https://api.stripe.com/v1/checkout/sessions', $request['url']);
    $this->assertSame('application/x-www-form-urlencoded', $request['headers']['Content-Type']);
    $this->assertSame('Bearer sk_test_kit', $request['headers']['Authorization']);
    parse_str((string) $request['body'], $fields);

    return $fields;
  }

  /**
   * A booking as its guest reads it.
   */
  private function booking(string $id): array {
    return $this->store()->one('SELECT * FROM {meethour_kit_bookings} WHERE id = :id', [':id' => $id]);
  }

  /**
   * Config tells the apps about payments.
   */
  public function testConfigTellsTheAppsAboutPayments(): void {
    $this->getJson('/api/kit/config')->assertOk()
      ->assertPath('payments', ['provider' => 'test', 'mode' => 'booking', 'price' => 2500, 'currency' => 'USD', 'label' => 'Seat']);
    $this->stripeMode();
    $this->getJson('/api/kit/config')->assertPath('payments.provider', 'stripe');
    $this->useCase('telehealth');
    $this->getJson('/api/kit/config')->assertPath('payments', NULL);
  }

  /**
   * An unpaid booking cannot join until a test payment marks it paid.
   */
  public function testAnUnpaidBookingCannotJoinUntilTestPaymentMarksItPaid(): void {
    $this->fakeDemo();
    $r = $this->book();
    $this->assertSame('unpaid', $r['booking']['paymentStatus']);
    $this->assertSame(2500, $r['booking']['amount']);
    $this->assertSame('USD', $r['booking']['currency']);
    $id = $r['booking']['id'];
    $token = ['X-Booking-Token' => $r['guestToken']];

    $this->postJson("/api/kit/bookings/$id/join", [], $token)->assertStatus(402)->assertJson(['error' => 'payment_required', 'message' => 'Please pay to join.']);
    // No demo token for an unpaid booking.
    $this->assertSame([], $this->http->sent());
    $this->postJson("/api/kit/bookings/$id/pay", [], ['X-Booking-Token' => 'wrong'])->assertStatus(404)->assertJson(['error' => 'not_found']);

    $paid = $this->postJson("/api/kit/bookings/$id/pay", [], $token)->assertOk()->assertPath('booking.paymentStatus', 'paid')->json();
    $this->assertArrayNotHasKey('checkoutUrl', $paid);
    $this->assertNotNull($this->booking($id)['paid_at']);
    // Already paid.
    $this->postJson("/api/kit/bookings/$id/pay", [], $token)->assertOk()->assertPath('booking.paymentStatus', 'paid');

    $this->postJson("/api/kit/bookings/$id/join", [], $token)->assertOk()->assertPath('join.role', 'guest');
    $this->assertSame(0, $this->http->count('stripe.com'));
  }

  /**
   * Kit price and kit currency override the use case price.
   */
  public function testKitPriceAndKitCurrencyOverrideTheUseCasePrice(): void {
    $this->env(['KIT_PRICE' => '1999', 'KIT_CURRENCY' => 'eur']);
    $this->getJson('/api/kit/config')->assertPath('payments.price', 1999)->assertPath('payments.currency', 'EUR');
    $r = $this->book();
    $this->assertSame(1999, $r['booking']['amount']);
    $this->assertSame('EUR', $r['booking']['currency']);
    // Not a price, not a currency code: the use case's.
    $this->env(['KIT_PRICE' => 'abc', 'KIT_CURRENCY' => 'euro']);
    $this->getJson('/api/kit/config')->assertPath('payments.price', 2500)->assertPath('payments.currency', 'USD');
  }

  /**
   * Bookings of use cases without payments need none.
   */
  public function testBookingsOfUseCasesWithoutPaymentsNeedNone(): void {
    $this->useCase('telehealth');
    $r = $this->postJson('/api/kit/bookings', ['name' => 'Jordan', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()])->json();
    $this->assertSame('none', $r['booking']['paymentStatus']);
    $this->assertNull($r['booking']['currency']);
    $this->postJson("/api/kit/bookings/{$r['booking']['id']}/pay", [], ['X-Booking-Token' => $r['guestToken']])->assertStatus(409)->assertJson(['error' => 'no_payment']);
  }

  /**
   * Sample bookings of paid use cases are paid.
   */
  public function testSampleBookingsOfPaidUseCasesArePaid(): void {
    $upcoming = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.bookings');
    $this->assertNotEmpty($upcoming);
    $this->assertSame(['paid'], array_values(array_unique(array_column($upcoming, 'paymentStatus'))));
  }

  /**
   * Stripe checkout for a booking with the contract fields.
   */
  public function testStripeCheckoutForBookingWithTheContractFields(): void {
    $this->stripeMode();
    $paidAtStripe = FALSE;
    $this->http->on('api.stripe.com/v1/checkout/sessions', ['id' => 'cs_test_1', 'url' => 'https://checkout.stripe.com/c/pay/cs_test_1', 'payment_status' => 'unpaid']);
    $this->http->on('api.stripe.com/v1/checkout/sessions/*', function () use (&$paidAtStripe) {
        return ['id' => 'cs_test_1', 'payment_status' => $paidAtStripe ? 'paid' : 'unpaid'];
    });
    $r = $this->book();
    $id = $r['booking']['id'];
    $token = ['X-Booking-Token' => $r['guestToken']];

    $return = "http://localhost:8080/visit/$id?checkout=1";
    $res = $this->postJson("/api/kit/bookings/$id/pay", ['returnUrl' => $return], $token)->assertOk()
      ->assertPath('checkoutUrl', 'https://checkout.stripe.com/c/pay/cs_test_1')->assertPath('booking.paymentStatus', 'unpaid');
    // The session id is not sent out.
    $this->assertStringNotContainsString('cs_test_1"', str_replace('https://checkout.stripe.com/c/pay/cs_test_1"', '', $res->body()));
    $this->assertSame([
      'mode' => 'payment',
      'line_items' => [['price_data' => ['currency' => 'usd', 'unit_amount' => '2500', 'product_data' => ['name' => 'Seat: ' . $r['session']['title']]], 'quantity' => '1']],
      'customer_email' => 'jordan@example.com',
      'client_reference_id' => $id,
      'metadata' => ['booking_id' => $id],
      'success_url' => $return,
      'cancel_url' => $return,
    ], $this->stripeForm());
    // Kept with the booking.
    $this->assertSame('cs_test_1', $this->booking($id)['checkout_id']);

    // A returnUrl that is not this kit: the kit's own page for the booking.
    $this->postJson("/api/kit/bookings/$id/pay", ['returnUrl' => 'https://evil.example/phish'], $token)->assertOk();
    $this->assertSame("http://localhost:8080/visit/$id/waiting", $this->stripeForm()['success_url']);
    $this->postJson("/api/kit/bookings/$id/pay", ['returnUrl' => 'http://localhost:8080.evil.example/'], $token)->assertOk();
    $this->assertSame("http://localhost:8080/visit/$id/waiting", $this->stripeForm()['cancel_url']);

    // Without webhooks: GET asks Stripe; unpaid stays unpaid (and cannot join), paid is marked paid.
    $this->getJson("/api/kit/bookings/$id", $token)->assertPath('booking.paymentStatus', 'unpaid');
    $this->postJson("/api/kit/bookings/$id/join", [], $token)->assertStatus(402);
    $paidAtStripe = TRUE;
    $this->getJson("/api/kit/bookings/$id", $token)->assertPath('booking.paymentStatus', 'paid');
    $get = $this->http->lastRequest('checkout/sessions/cs_test_1', 'GET');
    $this->assertSame('https://api.stripe.com/v1/checkout/sessions/cs_test_1', $get['url']);
    $this->assertSame('Bearer sk_test_kit', $get['headers']['Authorization']);

    // Paid: no new checkout.
    $before = count($this->http->sent());
    $paid = $this->postJson("/api/kit/bookings/$id/pay", [], $token)->assertOk()->assertPath('booking.paymentStatus', 'paid');
    $this->assertFalse($paid->has('checkoutUrl'));
    $this->assertCount($before, $this->http->sent());
  }

  /**
   * No customer email when the person gave none.
   */
  public function testNoCustomerEmailWhenThePersonGaveNone(): void {
    $this->stripeMode();
    $this->http->on('api.stripe.com/v1/checkout/sessions', ['id' => 'cs_2', 'url' => 'https://checkout.stripe.com/c/pay/cs_2']);
    $checkout = $this->service(Stripe::class)->createCheckout(['reference' => 'b_1', 'metadataKey' => 'booking_id', 'name' => 'Seat: Class', 'unitAmount' => 2500,
      'currency' => 'USD', 'quantity' => 1, 'email' => '', 'returnUrl' => 'http://localhost:8080/visit/b_1/waiting']);
    $this->assertSame(['id' => 'cs_2', 'url' => 'https://checkout.stripe.com/c/pay/cs_2'], $checkout);
    // Stripe refuses an empty one.
    $this->assertArrayNotHasKey('customer_email', $this->stripeForm());
  }

  /**
   * Stripe errors are payment failed.
   */
  public function testStripeErrorsArePaymentFailed(): void {
    $this->stripeMode();
    $this->http->on('api.stripe.com/*', FakeHttp::json(['error' => ['message' => 'Invalid currency: usd.', 'type' => 'invalid_request_error']], 400));
    $r = $this->book();
    $this->postJson("/api/kit/bookings/{$r['booking']['id']}/pay", [], ['X-Booking-Token' => $r['guestToken']])
      ->assertStatus(502)->assertJson(['error' => 'payment_failed', 'message' => 'Invalid currency: usd.']);
    $this->assertSame('unpaid', $this->booking($r['booking']['id'])['payment_status']);
    $this->http->on('api.stripe.com/*', FakeHttp::unreachable());
    $this->postJson("/api/kit/bookings/{$r['booking']['id']}/pay", [], ['X-Booking-Token' => $r['guestToken']])
      ->assertStatus(503)->assertJson(['error' => 'payment_unavailable']);
  }

  /**
   * The pages carry the payment texts.
   */
  public function testThePagesCarryThePaymentTexts(): void {
    $r = $this->book();
    $this->get("/visit/{$r['booking']['id']}/waiting")->assertOk()->assertSee('"pay":{"title":"Payment","button":"Pay {amount}"')
      ->assertSee('"payments":{"provider":"test","mode":"booking","price":2500')->assertSee('feather-credit-card');
    $this->get("/visit/{$r['booking']['id']}")->assertOk()->assertSee('Test payment: no money is taken.');
    $this->get('/host')->assertSee('"paidBookings":true')->assertSee('"payProvider":"test"');
    $this->useCase('telehealth');
    $this->get('/visit/b_1/waiting')->assertSee('"pay":null');
  }

}
