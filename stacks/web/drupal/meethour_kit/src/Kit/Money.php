<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Kit;

/**
 * Amounts in minor units (cents) as text for the pages ("$32.00", "€18.00", "¥500", "12.00 CHF").
 *
 * The pages' scripts format booking amounts with the browser's Intl.NumberFormat; this covers what the server renders
 * (the shop).
 */
final class Money {

  /**
   * Currencies without minor units (Stripe's zero-decimal currencies).
   */
  private const ZERO_DECIMAL = ['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];

  private const SYMBOLS = [
    'USD' => '$', 'EUR' => '€', 'GBP' => '£', 'INR' => '₹', 'JPY' => '¥', 'AUD' => 'A$', 'CAD' => 'CA$', 'NZD' => 'NZ$',
    'SGD' => 'S$', 'HKD' => 'HK$', 'BRL' => 'R$', 'MXN' => 'MX$',
  ];

  /**
   * An amount in minor units with its currency, for people to read.
   */
  public static function format(int $amount, string $currency): string {
    $c = strtoupper($currency);
    $zero = in_array($c, self::ZERO_DECIMAL, TRUE);
    $n = number_format($zero ? $amount : $amount / 100, $zero ? 0 : 2);

    return isset(self::SYMBOLS[$c]) ? self::SYMBOLS[$c] . $n : $n . ' ' . $c;
  }

}
