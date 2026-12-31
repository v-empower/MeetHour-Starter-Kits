<?php

namespace App\Support;

use App\Exceptions\KitError;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

/**
 * Stripe Checkout over plain HTTPS (no Stripe SDK needed): create a Checkout Session, read one back, and check the
 * Stripe-Signature of webhooks. Uses the kit owner's own Stripe account (STRIPE_SECRET_KEY; test keys work).
 * API reference: https://docs.stripe.com/api/checkout/sessions
 */
class Stripe
{
    public const API = 'https://api.stripe.com/v1';

    /** Webhook timestamps older (or newer) than this many seconds are refused. */
    public const TOLERANCE = 300;

    /**
     * Create a Checkout Session for one line item (form-encoded, as Stripe's API takes it).
     *
     * @param  array{reference: string, metadataKey: string, name: string, unitAmount: int, currency: string, quantity: int, email: string, returnUrl: string}  $item
     * @return array{id: string, url: string}
     */
    public function createCheckout(array $item): array
    {
        $fields = [
            'mode' => 'payment',
            'line_items[0][price_data][currency]' => strtolower($item['currency']),
            'line_items[0][price_data][unit_amount]' => $item['unitAmount'],
            'line_items[0][price_data][product_data][name]' => mb_substr($item['name'], 0, 250),
            'line_items[0][quantity]' => $item['quantity'],
        ];
        if ($item['email'] !== '') {
            $fields['customer_email'] = $item['email'];
        }
        $fields += [
            'client_reference_id' => $item['reference'],
            "metadata[{$item['metadataKey']}]" => $item['reference'],
            'success_url' => $item['returnUrl'],
            'cancel_url' => $item['returnUrl'],
        ];
        $json = $this->json($this->send(fn () => $this->http()->asForm()->post(self::API.'/checkout/sessions', $fields)));
        if (! is_string($json['id'] ?? null) || ! is_string($json['url'] ?? null)) {
            throw new KitError('payment_failed', 'Stripe did not return a payment page.', 502);
        }

        return ['id' => $json['id'], 'url' => $json['url']];
    }

    /** A Checkout Session (payment_status "paid" once the money is taken). */
    public function session(string $id): array
    {
        return $this->json($this->send(fn () => $this->http()->get(self::API.'/checkout/sessions/'.rawurlencode($id))));
    }

    /**
     * Stripe-Signature: "t=<unix>,v1=<hex>[,v1=...]". v1 = hex HMAC-SHA256 of "<t>.<raw body>" with the webhook's
     * signing secret, compared in constant time; t must be within TOLERANCE seconds of now. No secret: never valid.
     */
    public static function verifySignature(string $rawBody, ?string $header, string $secret, ?int $now = null): bool
    {
        if ($secret === '' || $header === null || trim($header) === '') {
            return false;
        }
        $timestamp = null;
        $signatures = [];
        foreach (explode(',', $header) as $part) {
            [$key, $value] = array_pad(explode('=', trim($part), 2), 2, '');
            if ($key === 't' && ctype_digit($value)) {
                $timestamp = (int) $value;
            } elseif ($key === 'v1' && $value !== '') {
                $signatures[] = strtolower($value);
            }
        }
        if ($timestamp === null || ! $signatures || abs(($now ?? time()) - $timestamp) > self::TOLERANCE) {
            return false;
        }
        $expected = hash_hmac('sha256', $timestamp.'.'.$rawBody, $secret);
        $match = false;
        foreach ($signatures as $signature) {
            $match = hash_equals($expected, $signature) || $match;
        }

        return $match;
    }

    /** The header Stripe would send for a body (tests, and trying the receiver by hand). */
    public static function signatureHeader(string $rawBody, string $secret, ?int $timestamp = null): string
    {
        $t = $timestamp ?? time();

        return 't='.$t.',v1='.hash_hmac('sha256', $t.'.'.$rawBody, $secret);
    }

    private function http()
    {
        return Http::withToken(Kit::stripeSecret())->acceptJson()->connectTimeout(8)->timeout(20);
    }

    private function send(callable $request): Response
    {
        try {
            return $request();
        } catch (ConnectionException) {
            throw new KitError('payment_unavailable', 'Stripe could not be reached. Please try again.', 503);
        }
    }

    private function json(Response $res): array
    {
        $json = json_decode($res->body(), true);
        if (! $res->successful() || ! is_array($json)) {
            $message = is_array($json) && is_string($json['error']['message'] ?? null) ? $json['error']['message'] : "Stripe answered HTTP {$res->status()}";
            throw new KitError('payment_failed', $message, 502);
        }

        return $json;
    }
}
