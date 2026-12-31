<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Support\Kit;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Inertia\Testing\AssertableInertia as Page;
use Tests\TestCase;

/** Paid bookings (contract 1.1 › Payments): test payments, Stripe Checkout (HTTP faked), 402 until paid. */
class PaymentsTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->useCase('paid-sessions');
    }

    /** A booking on the first class of the timetable. */
    private function book(array $headers = []): array
    {
        $session = $this->getJson('/api/kit/sessions')->json('sessions.0');

        return $this->postJson('/api/kit/bookings', ['name' => 'Jordan Reyes', 'email' => 'jordan@example.com', 'sessionId' => $session['id']], $headers)->assertCreated()->json();
    }

    private function stripeMode(): void
    {
        config(['kit.stripe.secret_key' => 'sk_test_kit', 'kit.stripe.webhook_secret' => 'whsec_kit']);
    }

    /** Parse the form-encoded body of the last request to a Stripe URL containing $part. */
    private function stripeForm(string $part = 'checkout/sessions'): array
    {
        $found = null;
        foreach (Http::recorded() as [$request]) {
            if (str_contains($request->url(), 'api.stripe.com/v1/'.$part) && $request->method() === 'POST') {
                $found = $request;
            }
        }
        $this->assertNotNull($found, "no Stripe request to $part");
        $this->assertStringStartsWith('application/x-www-form-urlencoded', $found->header('Content-Type')[0]);
        $this->assertSame('Bearer sk_test_kit', $found->header('Authorization')[0]);
        parse_str($found->body(), $fields);

        return $fields;
    }

    public function test_config_tells_the_apps_about_payments(): void
    {
        $this->getJson('/api/kit/config')->assertOk()
            ->assertJsonPath('payments', ['provider' => 'test', 'mode' => 'booking', 'price' => 2500, 'currency' => 'USD', 'label' => 'Seat']);
        $this->stripeMode();
        $this->getJson('/api/kit/config')->assertJsonPath('payments.provider', 'stripe');
        $this->useCase('telehealth');
        $this->getJson('/api/kit/config')->assertJsonPath('payments', null);
    }

    public function test_an_unpaid_booking_cannot_join_until_a_test_payment_marks_it_paid(): void
    {
        $this->fakeDemo();
        $r = $this->book();
        $this->assertSame('unpaid', $r['booking']['paymentStatus']);
        $this->assertSame(2500, $r['booking']['amount']);
        $this->assertSame('USD', $r['booking']['currency']);
        $id = $r['booking']['id'];
        $token = ['X-Booking-Token' => $r['guestToken']];

        $this->postJson("/api/kit/bookings/$id/join", [], $token)->assertStatus(402)->assertJson(['error' => 'payment_required', 'message' => 'Please pay to join.']);
        Http::assertNothingSent(); // no demo token for an unpaid booking
        $this->postJson("/api/kit/bookings/$id/pay", [], ['X-Booking-Token' => 'wrong'])->assertStatus(404)->assertJson(['error' => 'not_found']);

        $paid = $this->postJson("/api/kit/bookings/$id/pay", [], $token)->assertOk()->assertJsonPath('booking.paymentStatus', 'paid')->json();
        $this->assertArrayNotHasKey('checkoutUrl', $paid);
        $this->assertNotNull(Booking::find($id)->paid_at);
        $this->postJson("/api/kit/bookings/$id/pay", [], $token)->assertOk()->assertJsonPath('booking.paymentStatus', 'paid'); // already paid

        $this->postJson("/api/kit/bookings/$id/join", [], $token)->assertOk()->assertJsonPath('join.role', 'guest');
        Http::assertNotSent(fn (Request $req) => str_contains($req->url(), 'stripe.com'));
    }

    public function test_kit_price_and_kit_currency_override_the_use_case_price(): void
    {
        config(['kit.price' => '1999', 'kit.currency' => 'eur']);
        $this->getJson('/api/kit/config')->assertJsonPath('payments.price', 1999)->assertJsonPath('payments.currency', 'EUR');
        $r = $this->book();
        $this->assertSame(1999, $r['booking']['amount']);
        $this->assertSame('EUR', $r['booking']['currency']);
        config(['kit.price' => 'abc', 'kit.currency' => 'euro']); // not a price, not a currency code: the use case's
        $this->getJson('/api/kit/config')->assertJsonPath('payments.price', 2500)->assertJsonPath('payments.currency', 'USD');
    }

    public function test_bookings_of_use_cases_without_payments_need_none(): void
    {
        $this->useCase('telehealth');
        $r = $this->postJson('/api/kit/bookings', ['name' => 'Jordan', 'email' => 'jordan@example.com', 'startsAt' => $this->firstFreeSlot()])->json();
        $this->assertSame('none', $r['booking']['paymentStatus']);
        $this->postJson("/api/kit/bookings/{$r['booking']['id']}/pay", [], ['X-Booking-Token' => $r['guestToken']])->assertStatus(409)->assertJson(['error' => 'no_payment']);
    }

    public function test_sample_bookings_of_paid_use_cases_are_paid(): void
    {
        $upcoming = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.bookings');
        $this->assertNotEmpty($upcoming);
        $this->assertSame(['paid'], array_values(array_unique(array_column($upcoming, 'paymentStatus'))));
    }

    public function test_stripe_checkout_for_a_booking_with_the_contract_fields(): void
    {
        $this->stripeMode();
        $paidAtStripe = false;
        Http::fake([
            'api.stripe.com/v1/checkout/sessions' => Http::response(['id' => 'cs_test_1', 'url' => 'https://checkout.stripe.com/c/pay/cs_test_1', 'payment_status' => 'unpaid']),
            'api.stripe.com/v1/checkout/sessions/*' => function () use (&$paidAtStripe) {
                return Http::response(['id' => 'cs_test_1', 'payment_status' => $paidAtStripe ? 'paid' : 'unpaid']);
            },
        ]);
        $r = $this->book();
        $id = $r['booking']['id'];
        $token = ['X-Booking-Token' => $r['guestToken']];

        $return = "http://kit.test/visit/$id?checkout=1";
        $this->postJson("/api/kit/bookings/$id/pay", ['returnUrl' => $return], $token)->assertOk()
            ->assertJsonPath('checkoutUrl', 'https://checkout.stripe.com/c/pay/cs_test_1')->assertJsonPath('booking.paymentStatus', 'unpaid')
            ->assertJsonMissingPath('booking.checkoutId');
        $fields = $this->stripeForm();
        $this->assertSame([
            'mode' => 'payment',
            'line_items' => [['price_data' => ['currency' => 'usd', 'unit_amount' => '2500', 'product_data' => ['name' => 'Seat: '.$r['session']['title']]], 'quantity' => '1']],
            'customer_email' => 'jordan@example.com',
            'client_reference_id' => $id,
            'metadata' => ['booking_id' => $id],
            'success_url' => $return,
            'cancel_url' => $return,
        ], $fields);
        $this->assertSame('cs_test_1', Booking::find($id)->checkout_id); // kept with the booking, never sent out

        // A returnUrl that is not this kit: the kit's own page for the booking.
        $this->postJson("/api/kit/bookings/$id/pay", ['returnUrl' => 'https://evil.example/phish'], $token)->assertOk();
        $this->assertSame("http://kit.test/visit/$id/waiting", $this->stripeForm()['success_url']);
        $this->postJson("/api/kit/bookings/$id/pay", ['returnUrl' => 'http://kit.test.evil.example/'], $token)->assertOk();
        $this->assertSame("http://kit.test/visit/$id/waiting", $this->stripeForm()['cancel_url']);

        // Without webhooks: GET asks Stripe; unpaid stays unpaid (and cannot join), paid is marked paid.
        $this->getJson("/api/kit/bookings/$id", $token)->assertJsonPath('booking.paymentStatus', 'unpaid');
        $this->postJson("/api/kit/bookings/$id/join", [], $token)->assertStatus(402);
        $paidAtStripe = true;
        $this->getJson("/api/kit/bookings/$id", $token)->assertJsonPath('booking.paymentStatus', 'paid');
        Http::assertSent(fn (Request $req) => $req->method() === 'GET' && $req->url() === 'https://api.stripe.com/v1/checkout/sessions/cs_test_1' && $req->hasHeader('Authorization', 'Bearer sk_test_kit'));

        // Paid: no new checkout.
        $before = count(Http::recorded());
        $this->postJson("/api/kit/bookings/$id/pay", [], $token)->assertOk()->assertJsonPath('booking.paymentStatus', 'paid')->assertJsonMissingPath('checkoutUrl');
        $this->assertCount($before, Http::recorded());
    }

    public function test_stripe_errors_are_payment_failed(): void
    {
        $this->stripeMode();
        Http::fake(['api.stripe.com/*' => Http::response(['error' => ['message' => 'Invalid currency: usd.', 'type' => 'invalid_request_error']], 400)]);
        $r = $this->book();
        $this->postJson("/api/kit/bookings/{$r['booking']['id']}/pay", [], ['X-Booking-Token' => $r['guestToken']])
            ->assertStatus(502)->assertJson(['error' => 'payment_failed', 'message' => 'Invalid currency: usd.']);
        $this->assertSame('unpaid', Booking::find($r['booking']['id'])->payment_status);
    }

    public function test_the_pages_carry_the_payment_texts(): void
    {
        $r = $this->book();
        $waiting = $this->get("/visit/{$r['booking']['id']}/waiting")->assertOk()->assertInertia(fn (Page $p) => $p->component('Waiting')
            ->where('pay.title', 'Payment')->where('pay.button', 'Pay {amount}')
            ->where('payments', ['provider' => 'test', 'mode' => 'booking', 'price' => 2500, 'currency' => 'USD', 'label' => Kit::payment()['label']]));
        $this->assertStringContainsString('feather-credit-card', $waiting->inertiaProps('icons.pay'));
        $this->get("/visit/{$r['booking']['id']}")->assertOk()->assertInertia(fn (Page $p) => $p->component('Visit')->where('pay.test', 'Test payment: no money is taken.')->where('payments.provider', 'test'));
        $this->get('/host')->assertInertia(fn (Page $p) => $p->where('paidBookings', true)->where('payProvider', 'test')->where('pay.paid', 'Paid'));
        $this->useCase('telehealth');
        $this->get('/visit/b_1/waiting')->assertInertia(fn (Page $p) => $p->where('pay', null)->where('payments', null));
        $this->get('/host')->assertInertia(fn (Page $p) => $p->where('paidBookings', false)->where('payProvider', null));
    }
}
