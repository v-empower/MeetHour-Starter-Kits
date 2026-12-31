<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Kit;

use GuzzleHttp\ClientInterface;
use GuzzleHttp\Exception\GuzzleException;

/**
 * Stripe Checkout over plain HTTPS with Drupal's HTTP client (no Stripe SDK needed).
 *
 * Create a Checkout Session, read one back, and check the Stripe-Signature of webhooks. Uses the kit owner's own
 * Stripe account (STRIPE_SECRET_KEY; test keys work).
 * API reference: https://docs.stripe.com/api/checkout/sessions
 */
final class Stripe {

  public const API = 'https://api.stripe.com/v1';

  /**
   * Webhook timestamps older (or newer) than this many seconds are refused.
   */
  public const TOLERANCE = 300;

  public function __construct(private readonly ClientInterface $http, private readonly Kit $kit) {}

  /**
   * Create a Checkout Session for one line item (form-encoded, as Stripe's API takes it).
   *
   * @param array{reference: string, metadataKey: string, name: string, unitAmount: int, currency: string, quantity: int, email: string, returnUrl: string} $item
   *   What is paid for, and where Stripe sends the buyer back.
   *
   * @return array{id: string, url: string}
   *   The Checkout Session's id and payment page.
   */
  public function createCheckout(array $item): array {
    $fields = [
      'mode' => 'payment',
      'line_items[0][price_data][currency]' => strtolower($item['currency']),
      'line_items[0][price_data][unit_amount]' => $item['unitAmount'],
      'line_items[0][price_data][product_data][name]' => mb_substr($item['name'], 0, 250),
      'line_items[0][quantity]' => $item['quantity'],
    ];
    if ($item['email'] !== '') {
      // Stripe refuses an empty one.
      $fields['customer_email'] = $item['email'];
    }
    $fields += [
      'client_reference_id' => $item['reference'],
      "metadata[{$item['metadataKey']}]" => $item['reference'],
      'success_url' => $item['returnUrl'],
      'cancel_url' => $item['returnUrl'],
    ];
    $json = $this->send('POST', self::API . '/checkout/sessions', http_build_query($fields, '', '&', PHP_QUERY_RFC1738));
    if (!is_string($json['id'] ?? NULL) || !is_string($json['url'] ?? NULL)) {
      throw new KitError('payment_failed', 'Stripe did not return a payment page.', 502);
    }

    return ['id' => $json['id'], 'url' => $json['url']];
  }

  /**
   * A Checkout Session (payment_status "paid" once the money is taken).
   */
  public function session(string $id): array {
    return $this->send('GET', self::API . '/checkout/sessions/' . rawurlencode($id));
  }

  /**
   * Check a Stripe-Signature header: "t=<unix>,v1=<hex>[,v1=...]".
   *
   * The v1 value is the hex HMAC-SHA256 of "<t>.<raw body>" with the webhook's signing secret, compared in constant
   * time; t must be within TOLERANCE seconds of now. No secret: never valid.
   */
  public static function verifySignature(string $rawBody, ?string $header, string $secret, ?int $now = NULL): bool {
    if ($secret === '' || $header === NULL || trim($header) === '') {
      return FALSE;
    }
    $timestamp = NULL;
    $signatures = [];
    foreach (explode(',', $header) as $part) {
      [$key, $value] = array_pad(explode('=', trim($part), 2), 2, '');
      if ($key === 't' && ctype_digit($value)) {
        $timestamp = (int) $value;
      }
      elseif ($key === 'v1' && $value !== '') {
        $signatures[] = strtolower($value);
      }
    }
    if ($timestamp === NULL || !$signatures || abs(($now ?? time()) - $timestamp) > self::TOLERANCE) {
      return FALSE;
    }
    $expected = hash_hmac('sha256', $timestamp . '.' . $rawBody, $secret);
    $match = FALSE;
    foreach ($signatures as $signature) {
      $match = hash_equals($expected, $signature) || $match;
    }

    return $match;
  }

  /**
   * The header Stripe would send for a body (tests, and trying the receiver by hand).
   */
  public static function signatureHeader(string $rawBody, string $secret, ?int $timestamp = NULL): string {
    $t = $timestamp ?? time();

    return 't=' . $t . ',v1=' . hash_hmac('sha256', $t . '.' . $rawBody, $secret);
  }

  /**
   * One call to Stripe; its JSON answer. Stripe's errors become payment_failed, no connection payment_unavailable.
   */
  private function send(string $method, string $url, ?string $form = NULL): array {
    $headers = ['Authorization' => 'Bearer ' . $this->kit->stripeSecret(), 'Accept' => 'application/json'];
    if ($form !== NULL) {
      $headers['Content-Type'] = 'application/x-www-form-urlencoded';
    }
    try {
      $res = $this->http->request($method, $url, ['headers' => $headers, 'body' => $form ?? '', 'timeout' => 20, 'http_errors' => FALSE]);
      $status = $res->getStatusCode();
      $json = json_decode((string) $res->getBody(), TRUE);
    }
    catch (GuzzleException) {
      throw new KitError('payment_unavailable', 'Stripe could not be reached. Please try again.', 503);
    }
    if ($status < 200 || $status >= 300 || !is_array($json)) {
      $message = is_array($json) && is_string($json['error']['message'] ?? NULL) ? $json['error']['message'] : "Stripe answered HTTP $status";
      throw new KitError('payment_failed', $message, 502);
    }

    return $json;
  }

}
