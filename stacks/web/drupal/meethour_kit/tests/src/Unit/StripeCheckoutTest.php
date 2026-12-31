<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Unit;

use Drupal\Core\Site\Settings;
use Drupal\Tests\UnitTestCase;
use Drupal\meethour_kit\Kit\Kit;
use Drupal\meethour_kit\Kit\KitEnv;
use Drupal\meethour_kit\Kit\KitError;
use Drupal\meethour_kit\Kit\Stripe;
use GuzzleHttp\Client;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests the Stripe client: Checkout Sessions over plain HTTPS, with Guzzle's mock handler instead of Stripe.
 */
#[Group('meethour_kit')]
final class StripeCheckoutTest extends UnitTestCase {

  /**
   * The requests the client sent.
   */
  private array $history = [];

  /**
   * {@inheritdoc}
   */
  protected function tearDown(): void {
    KitEnv::reset();
    parent::tearDown();
  }

  /**
   * A Stripe client whose HTTP answers are $answers, in order.
   */
  private function stripe(array $answers): Stripe {
    KitEnv::set(['STRIPE_SECRET_KEY' => 'sk_test_kit']);
    $stack = HandlerStack::create(new MockHandler($answers));
    $stack->push(Middleware::history($this->history));

    return new Stripe(new Client(['handler' => $stack]), new Kit(new KitEnv(new Settings([]))));
  }

  /**
   * One line item, form-encoded with the contract's fields; the Checkout Session's id and url come back.
   */
  public function testCreateCheckoutSendsTheContractFields(): void {
    $stripe = $this->stripe([new Response(200, [], (string) json_encode(['id' => 'cs_1', 'url' => 'https://checkout.stripe.com/c/pay/cs_1']))]);
    $checkout = $stripe->createCheckout([
      'reference' => 'b_1',
      'metadataKey' => 'booking_id',
      'name' => 'Seat: Class',
      'unitAmount' => 2500,
      'currency' => 'USD',
      'quantity' => 1,
      'email' => 'jordan@example.com',
      'returnUrl' => 'http://localhost:8080/visit/b_1/waiting',
    ]);
    $this->assertSame(['id' => 'cs_1', 'url' => 'https://checkout.stripe.com/c/pay/cs_1'], $checkout);

    $request = $this->history[0]['request'];
    $this->assertSame('POST', $request->getMethod());
    $this->assertSame('https://api.stripe.com/v1/checkout/sessions', (string) $request->getUri());
    $this->assertSame('Bearer sk_test_kit', $request->getHeaderLine('Authorization'));
    $this->assertSame('application/x-www-form-urlencoded', $request->getHeaderLine('Content-Type'));
    parse_str((string) $request->getBody(), $form);
    $this->assertSame([
      'mode' => 'payment',
      'line_items' => [['price_data' => ['currency' => 'usd', 'unit_amount' => '2500', 'product_data' => ['name' => 'Seat: Class']], 'quantity' => '1']],
      'customer_email' => 'jordan@example.com',
      'client_reference_id' => 'b_1',
      'metadata' => ['booking_id' => 'b_1'],
      'success_url' => 'http://localhost:8080/visit/b_1/waiting',
      'cancel_url' => 'http://localhost:8080/visit/b_1/waiting',
    ], $form);
  }

  /**
   * Stripe refuses an empty customer_email, so none is sent without an e-mail.
   */
  public function testNoCustomerEmailWithoutAnEmail(): void {
    $stripe = $this->stripe([new Response(200, [], (string) json_encode(['id' => 'cs_2', 'url' => 'https://checkout.stripe.com/c/pay/cs_2']))]);
    $stripe->createCheckout(['reference' => 'o_1', 'metadataKey' => 'order_id', 'name' => 'Mug', 'unitAmount' => 1800, 'currency' => 'eur', 'quantity' => 2, 'email' => '', 'returnUrl' => 'http://localhost:8080/']);
    parse_str((string) $this->history[0]['request']->getBody(), $form);
    $this->assertArrayNotHasKey('customer_email', $form);
    $this->assertSame(['order_id' => 'o_1'], $form['metadata']);
    $this->assertSame('2', $form['line_items'][0]['quantity']);
  }

  /**
   * Reading a Checkout Session back is a GET with the secret key.
   */
  public function testSessionReadsTheCheckoutBack(): void {
    $stripe = $this->stripe([new Response(200, [], (string) json_encode(['id' => 'cs_1', 'payment_status' => 'paid']))]);
    $this->assertSame('paid', $stripe->session('cs_1')['payment_status']);
    $this->assertSame('GET', $this->history[0]['request']->getMethod());
    $this->assertSame('https://api.stripe.com/v1/checkout/sessions/cs_1', (string) $this->history[0]['request']->getUri());
  }

  /**
   * Stripe's errors become payment_failed (502) with Stripe's message; no connection is payment_unavailable (503).
   */
  public function testErrorsBecomeKitErrors(): void {
    $stripe = $this->stripe([
      new Response(400, [], (string) json_encode(['error' => ['message' => 'Invalid currency: usd.']])),
      new ConnectException('Connection refused', new Request('GET', 'https://api.stripe.com/v1/checkout/sessions/cs_1')),
      new Response(200, [], (string) json_encode(['id' => 'cs_3'])),
    ]);
    $item = ['reference' => 'b_1', 'metadataKey' => 'booking_id', 'name' => 'Seat', 'unitAmount' => 2500, 'currency' => 'USD', 'quantity' => 1, 'email' => '', 'returnUrl' => 'http://localhost:8080/'];
    try {
      $stripe->createCheckout($item);
      $this->fail('Expected payment_failed');
    }
    catch (KitError $e) {
      $this->assertSame(['payment_failed', 502, 'Invalid currency: usd.'], [$e->errorCode, $e->status, $e->getMessage()]);
    }
    try {
      $stripe->session('cs_1');
      $this->fail('Expected payment_unavailable');
    }
    catch (KitError $e) {
      $this->assertSame(['payment_unavailable', 503], [$e->errorCode, $e->status]);
    }
    try {
      // An answer without a payment page.
      $stripe->createCheckout($item);
      $this->fail('Expected payment_failed');
    }
    catch (KitError $e) {
      $this->assertSame('payment_failed', $e->errorCode);
    }
  }

}
