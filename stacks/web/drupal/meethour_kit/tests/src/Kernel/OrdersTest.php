<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use Drupal\meethour_kit\Kit\KitService;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests products and orders (live shopping, fundraising).
 *
 * Products and orders (contract 1.1 › Payments › Orders): live shopping and fundraising.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class OrdersTest extends KitKernelTestBase {

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    $this->useCase('live-shopping');
  }

  /**
   * Place an order.
   */
  private function order(array $body = []): array {
    return $this->postJson('/api/kit/orders', array_merge(['productId' => 'p_1', 'quantity' => 2, 'name' => 'Jordan Reyes', 'email' => 'Jordan@Example.com'], $body))
      ->assertStatus(201)->json();
  }

  /**
   * Products come from the use case.
   */
  public function testProductsComeFromTheUseCase(): void {
    $r = $this->getJson('/api/kit/products')->assertOk()
      ->assertPath('products.0', ['id' => 'p_1', 'name' => 'Linen apron', 'description' => 'Stonewashed linen, adjustable straps.', 'price' => 3200, 'currency' => 'USD', 'imageUrl' => '']);
    $this->assertCount(4, $r->json('products'));
    $this->getJson('/api/kit/config')->assertPath('payments', ['provider' => 'test', 'mode' => 'products', 'price' => NULL, 'currency' => 'USD', 'label' => NULL]);
    $this->useCase('telehealth');
    $this->getJson('/api/kit/products')->assertOk()->assertExactJson(['products' => []]);
    $this->postJson('/api/kit/orders', ['productId' => 'p_1', 'name' => 'Jordan', 'email' => 'jordan@example.com'])->assertStatus(404);
  }

  /**
   * Kit config products replace the list.
   */
  public function testKitConfigProductsReplaceTheList(): void {
    $this->writeKitConfig(['theme' => 'clinic', 'useCase' => 'live-shopping', 'products' => [
      ['id' => 'tee', 'name' => 'T-shirt', 'description' => 'Organic cotton', 'price' => 2000, 'currency' => 'eur', 'image' => '/img/tee.jpg'],
      ['id' => 'cap', 'name' => 'Cap', 'price' => 1500, 'imageUrl' => 'https://cdn.example.com/cap.png'],
      ['id' => 'bad', 'name' => 'No price'],
    ]]);
    $this->getJson('/api/kit/products')->assertOk()->assertExactJson(['products' => [
      ['id' => 'tee', 'name' => 'T-shirt', 'description' => 'Organic cotton', 'price' => 2000, 'currency' => 'EUR', 'imageUrl' => 'http://localhost:8080/img/tee.jpg'],
      ['id' => 'cap', 'name' => 'Cap', 'description' => '', 'price' => 1500, 'currency' => 'USD', 'imageUrl' => 'https://cdn.example.com/cap.png'],
    ]]);
    $this->postJson('/api/kit/orders', ['productId' => 'p_1', 'name' => 'Jordan', 'email' => 'jordan@example.com'])->assertStatus(404);
    $this->assertSame(1500, $this->order(['productId' => 'cap', 'quantity' => NULL])['order']['amount']);
  }

  /**
   * A test order is paid at once and read back with its token.
   */
  public function testTestOrderIsPaidAtOnceAndReadBackWithItsToken(): void {
    $r = $this->order();
    $this->assertSame(['order', 'orderToken'], array_keys($r));
    $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]{43,}$/', $r['orderToken']);
    $this->assertSame(['id', 'productId', 'productName', 'quantity', 'amount', 'currency', 'buyerName', 'buyerEmail', 'status', 'createdAt', 'paidAt'], array_keys($r['order']));
    $this->assertSame(['productId' => 'p_1', 'productName' => 'Linen apron', 'quantity' => 2, 'amount' => 6400, 'currency' => 'USD', 'buyerName' => 'Jordan Reyes',
      'buyerEmail' => 'jordan@example.com', 'status' => 'paid'], array_intersect_key($r['order'], array_flip(['productId', 'productName', 'quantity', 'amount', 'currency', 'buyerName', 'buyerEmail', 'status'])));
    $this->assertNotNull($r['order']['paidAt']);

    // Only the token's hash is kept.
    $stored = $this->store()->one('SELECT * FROM {meethour_kit_orders} WHERE id = :id', [':id' => $r['order']['id']]);
    $this->assertSame(KitService::hash($r['orderToken']), $stored['token_hash']);
    $this->assertStringNotContainsString($r['orderToken'], (string) json_encode($stored));

    $url = "/api/kit/orders/{$r['order']['id']}";
    $this->getJson($url)->assertStatus(404)->assertJson(['error' => 'not_found']);
    $this->getJson($url, ['X-Order-Token' => 'wrong'])->assertStatus(404);
    $this->getJson('/api/kit/orders/o_missing', ['X-Order-Token' => $r['orderToken']])->assertStatus(404);
    $read = $this->getJson($url, ['X-Order-Token' => $r['orderToken']])->assertOk()->assertPath('order.id', $r['order']['id']);
    $this->assertStringNotContainsString('token', $read->body());
    $this->assertSame([], $this->http->sent());
  }

  /**
   * Orders are validated.
   */
  public function testOrdersAreValidated(): void {
    $this->postJson('/api/kit/orders', ['productId' => 'nope', 'name' => 'Jordan', 'email' => 'jordan@example.com'])->assertStatus(404)->assertJson(['error' => 'not_found']);
    foreach ([0, 11, 2.5, 'abc', -1, TRUE] as $quantity) {
      $this->postJson('/api/kit/orders', ['productId' => 'p_1', 'quantity' => $quantity, 'name' => 'Jordan', 'email' => 'jordan@example.com'])
        ->assertStatus(422)->assertJson(['error' => 'invalid', 'message' => 'Please choose a quantity from 1 to 10.']);
    }
    $this->postJson('/api/kit/orders', ['productId' => 'p_1', 'name' => '', 'email' => 'jordan@example.com'])->assertStatus(422)->assertJson(['message' => 'Please enter your name.']);
    $this->postJson('/api/kit/orders', ['productId' => 'p_1', 'name' => 'Jordan', 'email' => 'nope'])->assertStatus(422)->assertJson(['message' => 'Please enter a valid e-mail address.']);
    $this->assertSame(1, $this->order(['quantity' => '1'])['order']['quantity']);
    $this->assertSame(10, $this->order(['quantity' => 10])['order']['quantity']);
    $this->assertSame(1, $this->order(['quantity' => NULL])['order']['quantity']);
  }

  /**
   * The host sees the latest orders.
   */
  public function testTheHostSeesTheLatestOrders(): void {
    $sample = $this->getJson('/api/kit/host/overview', $this->signHost())->assertOk()->json('orders');
    // demo: two paid sample orders.
    $this->assertCount(2, $sample);
    $mine = $this->order();
    $orders = $this->getJson('/api/kit/host/overview', $this->signHost())->json('orders');
    $this->assertCount(3, $orders);
    // Newest first.
    $this->assertSame($mine['order']['id'], $orders[0]['id']);
    for ($i = 0; $i < 20; $i++) {
      $this->order(['quantity' => 1]);
    }
    $this->assertCount(20, $this->getJson('/api/kit/host/overview', $this->signHost())->json('orders'));
  }

  /**
   * A Stripe order opens Stripe checkout and is marked paid when Stripe says so.
   */
  public function testStripeOrderOpensStripeCheckoutAndIsMarkedPaidWhenStripeSaysSo(): void {
    $this->env(['STRIPE_SECRET_KEY' => 'sk_test_kit']);
    $paidAtStripe = FALSE;
    $this->http->on('api.stripe.com/v1/checkout/sessions', ['id' => 'cs_order_1', 'url' => 'https://checkout.stripe.com/c/pay/cs_order_1']);
    $this->http->on('api.stripe.com/v1/checkout/sessions/*', function () use (&$paidAtStripe) {
        return ['id' => 'cs_order_1', 'payment_status' => $paidAtStripe ? 'paid' : 'unpaid'];
    });
    $r = $this->order(['productId' => 'p_2', 'quantity' => 3]);
    $this->assertSame(['order', 'orderToken', 'checkoutUrl'], array_keys($r));
    $this->assertSame('https://checkout.stripe.com/c/pay/cs_order_1', $r['checkoutUrl']);
    $this->assertSame('unpaid', $r['order']['status']);
    $this->assertSame(5400, $r['order']['amount']);
    $id = $r['order']['id'];

    $sent = $this->http->lastRequest('checkout/sessions', 'POST');
    $this->assertSame('https://api.stripe.com/v1/checkout/sessions', $sent['url']);
    $this->assertSame('Bearer sk_test_kit', $sent['headers']['Authorization']);
    parse_str((string) $sent['body'], $fields);
    $this->assertSame([
      'mode' => 'payment',
      'line_items' => [['price_data' => ['currency' => 'usd', 'unit_amount' => '1800', 'product_data' => ['name' => 'Ceramic mug']], 'quantity' => '3']],
      'customer_email' => 'jordan@example.com',
      'client_reference_id' => $id,
      'metadata' => ['order_id' => $id],
      'success_url' => "http://localhost:8080/?order=$id",
      'cancel_url' => "http://localhost:8080/?order=$id",
    ], $fields);
    $this->assertSame('cs_order_1', $this->store()->value('SELECT checkout_id FROM {meethour_kit_orders} WHERE id = :id', [':id' => $id]));

    $headers = ['X-Order-Token' => $r['orderToken']];
    $this->getJson("/api/kit/orders/$id", $headers)->assertPath('order.status', 'unpaid');
    $paidAtStripe = TRUE;
    $this->getJson("/api/kit/orders/$id", $headers)->assertPath('order.status', 'paid');
    $this->assertSame('https://api.stripe.com/v1/checkout/sessions/cs_order_1', $this->http->lastRequest('checkout/sessions/', 'GET')['url']);

    $this->order(['returnUrl' => 'http://localhost:8080/visit/b_1?checkout=order']);
    parse_str((string) $this->http->lastRequest('checkout/sessions', 'POST')['body'], $fields);
    $this->assertSame('http://localhost:8080/visit/b_1?checkout=order', $fields['success_url']);
  }

  /**
   * The home and visit pages show the shop.
   */
  public function testTheHomeAndVisitPagesShowTheShop(): void {
    $this->get('/')->assertOk()->assertSee('data-shop')->assertSee('Linen apron')->assertSee('$32.00')->assertSee('Gift card')
      ->assertSee('data-buy="p_1"')->assertSee('feather-gift')->assertSee('Test payment: no money is taken.')->assertSee('/js/shop.js')
      ->assertSee('id="kit-shop"');
    $this->get('/visit/b_1')->assertOk()->assertSee('class="shop-panel card"')->assertSee('Ceramic mug')->assertSee('/js/shop.js');
    $this->get('/host')->assertSee('"shop":{"title":"Shop"');
    $this->useCase('fundraising');
    $this->get('/')->assertSee('Give $10')->assertSee('>Give</button>');
    $this->useCase('telehealth');
    $this->get('/')->assertDontSee('data-shop')->assertDontSee('/js/shop.js');
    $this->get('/host')->assertSee('"shop":null');
  }

}
