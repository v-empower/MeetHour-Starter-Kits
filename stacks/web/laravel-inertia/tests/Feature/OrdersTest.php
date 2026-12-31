<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Support\Kit;
use App\Support\KitService;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Page;
use Tests\TestCase;

/** Products and orders (contract 1.1 › Payments › Orders): live shopping and fundraising. */
class OrdersTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->useCase('live-shopping');
    }

    private function order(array $body = []): array
    {
        return $this->postJson('/api/kit/orders', array_merge(['productId' => 'p_1', 'quantity' => 2, 'name' => 'Jordan Reyes', 'email' => 'Jordan@Example.com'], $body))
            ->assertCreated()->json();
    }

    public function test_products_come_from_the_use_case(): void
    {
        $this->getJson('/api/kit/products')->assertOk()->assertJsonCount(4, 'products')
            ->assertJsonPath('products.0', ['id' => 'p_1', 'name' => 'Linen apron', 'description' => 'Stonewashed linen, adjustable straps.', 'price' => 3200, 'currency' => 'USD', 'imageUrl' => '']);
        $this->getJson('/api/kit/config')->assertJsonPath('payments', ['provider' => 'test', 'mode' => 'products', 'price' => null, 'currency' => 'USD', 'label' => null]);
        $this->useCase('telehealth');
        $this->getJson('/api/kit/products')->assertOk()->assertExactJson(['products' => []]);
        $this->postJson('/api/kit/orders', ['productId' => 'p_1', 'name' => 'Jordan', 'email' => 'jordan@example.com'])->assertStatus(404);
    }

    public function test_kit_config_products_replace_the_list(): void
    {
        $this->writeKitConfig(['theme' => 'clinic', 'useCase' => 'live-shopping', 'products' => [
            ['id' => 'tee', 'name' => 'T-shirt', 'description' => 'Organic cotton', 'price' => 2000, 'currency' => 'eur', 'image' => '/img/tee.jpg'],
            ['id' => 'cap', 'name' => 'Cap', 'price' => 1500, 'imageUrl' => 'https://cdn.example.com/cap.png'],
            ['id' => 'bad', 'name' => 'No price'],
        ]]);
        $this->getJson('/api/kit/products')->assertOk()->assertExactJson(['products' => [
            ['id' => 'tee', 'name' => 'T-shirt', 'description' => 'Organic cotton', 'price' => 2000, 'currency' => 'EUR', 'imageUrl' => 'http://kit.test/img/tee.jpg'],
            ['id' => 'cap', 'name' => 'Cap', 'description' => '', 'price' => 1500, 'currency' => 'USD', 'imageUrl' => 'https://cdn.example.com/cap.png'],
        ]]);
        $this->postJson('/api/kit/orders', ['productId' => 'p_1', 'name' => 'Jordan', 'email' => 'jordan@example.com'])->assertStatus(404);
        $this->assertSame(1500, $this->order(['productId' => 'cap', 'quantity' => null])['order']['amount']);
    }

    public function test_a_test_order_is_paid_at_once_and_read_back_with_its_token(): void
    {
        $r = $this->order();
        $this->assertSame(['order', 'orderToken'], array_keys($r));
        $this->assertMatchesRegularExpression('/^[A-Za-z0-9_-]{43,}$/', $r['orderToken']);
        $this->assertSame(['id', 'productId', 'productName', 'quantity', 'amount', 'currency', 'buyerName', 'buyerEmail', 'status', 'createdAt', 'paidAt'], array_keys($r['order']));
        $this->assertSame(['productId' => 'p_1', 'productName' => 'Linen apron', 'quantity' => 2, 'amount' => 6400, 'currency' => 'USD', 'buyerName' => 'Jordan Reyes',
            'buyerEmail' => 'jordan@example.com', 'status' => 'paid'], array_intersect_key($r['order'], array_flip(['productId', 'productName', 'quantity', 'amount', 'currency', 'buyerName', 'buyerEmail', 'status'])));
        $this->assertNotNull($r['order']['paidAt']);

        // Only the token's hash is kept.
        $stored = Order::find($r['order']['id']);
        $this->assertSame(KitService::hash($r['orderToken']), $stored->token_hash);
        $this->assertStringNotContainsString($r['orderToken'], json_encode($stored->getAttributes()));

        $url = "/api/kit/orders/{$r['order']['id']}";
        $this->getJson($url)->assertStatus(404)->assertJson(['error' => 'not_found']);
        $this->getJson($url, ['X-Order-Token' => 'wrong'])->assertStatus(404);
        $this->getJson('/api/kit/orders/o_missing', ['X-Order-Token' => $r['orderToken']])->assertStatus(404);
        $this->getJson($url, ['X-Order-Token' => $r['orderToken']])->assertOk()->assertJsonPath('order.id', $r['order']['id'])->assertJsonMissingPath('order.tokenHash');
        Http::assertNothingSent();
    }

    public function test_orders_are_validated(): void
    {
        $this->postJson('/api/kit/orders', ['productId' => 'nope', 'name' => 'Jordan', 'email' => 'jordan@example.com'])->assertStatus(404)->assertJson(['error' => 'not_found']);
        foreach ([0, 11, 2.5, 'abc', -1, true] as $quantity) {
            $this->postJson('/api/kit/orders', ['productId' => 'p_1', 'quantity' => $quantity, 'name' => 'Jordan', 'email' => 'jordan@example.com'])
                ->assertStatus(422)->assertJson(['error' => 'invalid', 'message' => 'Please choose a quantity from 1 to 10.']);
        }
        $this->postJson('/api/kit/orders', ['productId' => 'p_1', 'name' => '', 'email' => 'jordan@example.com'])->assertStatus(422)->assertJson(['message' => 'Please enter your name.']);
        $this->postJson('/api/kit/orders', ['productId' => 'p_1', 'name' => 'Jordan', 'email' => 'nope'])->assertStatus(422)->assertJson(['message' => 'Please enter a valid e-mail address.']);
        $this->assertSame(1, $this->order(['quantity' => '1'])['order']['quantity']);
        $this->assertSame(10, $this->order(['quantity' => 10])['order']['quantity']);
        $this->assertSame(1, $this->order(['quantity' => null])['order']['quantity']);
    }

    public function test_the_host_sees_the_latest_orders(): void
    {
        $sample = $this->getJson('/api/kit/host/overview', $this->signHost())->assertOk()->json('orders');
        $this->assertCount(2, $sample); // demo: two paid sample orders
        $mine = $this->order();
        $orders = $this->getJson('/api/kit/host/overview', $this->signHost())->json('orders');
        $this->assertCount(3, $orders);
        $this->assertSame($mine['order']['id'], $orders[0]['id']); // newest first
        for ($i = 0; $i < 20; $i++) {
            $this->order(['quantity' => 1]);
        }
        $this->getJson('/api/kit/host/overview', $this->signHost())->assertJsonCount(20, 'orders');
        $this->useCase('telehealth');
        $this->getJson('/api/kit/host/overview', $this->signHost())->assertJsonStructure(['orders']);
    }

    public function test_a_stripe_order_opens_stripe_checkout_and_is_marked_paid_when_stripe_says_so(): void
    {
        config(['kit.stripe.secret_key' => 'sk_test_kit']);
        $paidAtStripe = false;
        Http::fake([
            'api.stripe.com/v1/checkout/sessions' => Http::response(['id' => 'cs_order_1', 'url' => 'https://checkout.stripe.com/c/pay/cs_order_1']),
            'api.stripe.com/v1/checkout/sessions/*' => function () use (&$paidAtStripe) {
                return Http::response(['id' => 'cs_order_1', 'payment_status' => $paidAtStripe ? 'paid' : 'unpaid']);
            },
        ]);
        $r = $this->order(['productId' => 'p_2', 'quantity' => 3]);
        $this->assertSame(['order', 'orderToken', 'checkoutUrl'], array_keys($r));
        $this->assertSame('https://checkout.stripe.com/c/pay/cs_order_1', $r['checkoutUrl']);
        $this->assertSame('unpaid', $r['order']['status']);
        $this->assertSame(5400, $r['order']['amount']);
        $id = $r['order']['id'];

        $sent = collect(Http::recorded())->first(fn ($pair) => $pair[0]->method() === 'POST')[0];
        $this->assertSame('https://api.stripe.com/v1/checkout/sessions', $sent->url());
        $this->assertTrue($sent->hasHeader('Authorization', 'Bearer sk_test_kit'));
        parse_str($sent->body(), $fields);
        $this->assertSame([
            'mode' => 'payment',
            'line_items' => [['price_data' => ['currency' => 'usd', 'unit_amount' => '1800', 'product_data' => ['name' => 'Ceramic mug']], 'quantity' => '3']],
            'customer_email' => 'jordan@example.com',
            'client_reference_id' => $id,
            'metadata' => ['order_id' => $id],
            'success_url' => "http://kit.test/?order=$id",
            'cancel_url' => "http://kit.test/?order=$id",
        ], $fields);
        $this->assertSame('cs_order_1', Order::find($id)->checkout_id);

        $headers = ['X-Order-Token' => $r['orderToken']];
        $this->getJson("/api/kit/orders/$id", $headers)->assertJsonPath('order.status', 'unpaid');
        $paidAtStripe = true;
        $this->getJson("/api/kit/orders/$id", $headers)->assertJsonPath('order.status', 'paid');
        Http::assertSent(fn (Request $req) => $req->method() === 'GET' && $req->url() === 'https://api.stripe.com/v1/checkout/sessions/cs_order_1');

        $this->order(['returnUrl' => 'http://kit.test/visit/b_1?checkout=order']);
        parse_str(collect(Http::recorded())->filter(fn ($pair) => $pair[0]->method() === 'POST')->last()[0]->body(), $fields);
        $this->assertSame('http://kit.test/visit/b_1?checkout=order', $fields['success_url']);
    }

    public function test_the_home_and_visit_pages_show_the_shop(): void
    {
        $home = $this->get('/')->assertOk()->assertInertia(fn (Page $p) => $p->component('Home')
            ->where('shop.products.0', ['id' => 'p_1', 'name' => 'Linen apron', 'description' => Kit::products()[0]['description'], 'price' => 3200, 'currency' => 'USD', 'imageUrl' => ''])
            ->where('shop.products.3.name', 'Gift card')->where('shop.provider', 'test')->where('shop.pay.test', 'Test payment: no money is taken.')->where('shop.copy.buy', 'Buy'));
        $this->assertStringContainsString('feather-gift', $home->inertiaProps('shop.icons.product'));
        $this->get('/visit/b_1')->assertOk()->assertInertia(fn (Page $p) => $p->component('Visit')->where('shop.products.1.name', 'Ceramic mug'));
        $this->get('/host')->assertInertia(fn (Page $p) => $p->where('shop.title', 'Shop')->where('shop.orders', 'Orders'));
        $this->useCase('fundraising');
        $this->get('/')->assertInertia(fn (Page $p) => $p->where('shop.products.0.name', 'Give $10')->where('shop.copy.buy', 'Give'));
        $this->useCase('telehealth');
        $this->get('/')->assertInertia(fn (Page $p) => $p->where('shop', null));
        $this->get('/visit/b_1')->assertInertia(fn (Page $p) => $p->where('shop', null));
        $this->get('/host')->assertInertia(fn (Page $p) => $p->where('shop', null));
    }
}
