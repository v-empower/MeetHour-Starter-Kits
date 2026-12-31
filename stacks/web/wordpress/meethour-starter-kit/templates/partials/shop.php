<?php
/**
 * Shop panel (payment.mode "products": live shopping, fundraising): the buyer's name and e-mail, the products as cards
 * (an icon tile, or the product's own picture when kit.config.json gives one), Buy, and this device's orders with
 * their status. assets/js/shop.js sends the orders. Test payments say so; Stripe opens its payment page.
 *
 * @package MeetHour\StarterKit
 *
 * @var array $shop    Products, texts and the payment provider.
 * @var bool  $compact Under the meeting (true) or a section of the home page (false).
 */

use MeetHour\StarterKit\Icon;
use MeetHour\StarterKit\Kit;
use MeetHour\StarterKit\Money;
use MeetHour\StarterKit\View;

defined( 'ABSPATH' ) || exit;

$fill      = fn ( $s, $extra = [] ) => Kit::fill( $s, $extra );
$c         = $shop['copy'];
$shop_data = [
	'copy'     => $shop['copy'],
	'pay'      => $shop['pay'],
	'provider' => $shop['provider'],
	'vars'     => $shop['vars'],
];
$quantity  = $fill( $c['quantity'] ?? 'Quantity' );
?>
<section class="<?php echo esc_attr( $compact ? 'shop-panel card' : 'section shop-section' ); ?>" id="shop" aria-labelledby="shop-title" data-shop>
	<div class="<?php echo esc_attr( $compact ? '' : 'wrap' ); ?>">
		<div class="shop-head">
			<h2 id="shop-title"><?php echo esc_html( $fill( $c['title'] ?? 'Shop' ) ); ?></h2>
			<?php if ( 'test' === $shop['provider'] ) : ?>
				<p class="pay-note"><?php echo Icon::svg( 'info', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- inline SVG from the bundled icon set ?><span><?php echo esc_html( $shop['pay']['test'] ?? 'Test payment: no money is taken.' ); ?></span></p>
			<?php endif; ?>
		</div>
		<div class="shop">
			<form class="card shop-buyer" data-shop-buyer novalidate aria-label="Your details">
				<div class="field"><label for="shop-name">Your name</label><input class="input" id="shop-name" name="name" autocomplete="name" maxlength="60" required></div>
				<div class="field"><label for="shop-email">E-mail</label><input class="input" id="shop-email" name="email" type="email" autocomplete="email" required></div>
				<div data-shop-status aria-live="polite"></div>
			</form>
			<div class="products">
				<?php foreach ( $shop['products'] as $p ) : ?>
					<article class="card product" data-product="<?php echo esc_attr( $p['id'] ); ?>">
						<div class="product-top">
							<span class="product-tile">
							<?php
							if ( '' !== $p['imageUrl'] ) :
								?>
								<img src="<?php echo esc_url( $p['imageUrl'] ); ?>" alt="">
								<?php
							else :
								echo Icon::svg( 'gift', 22 ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- inline SVG from the bundled icon set
							endif;
							?>
							</span>
							<div class="product-body">
								<h3><?php echo esc_html( $p['name'] ); ?></h3>
								<?php if ( '' !== $p['description'] ) : ?>
									<p class="muted"><?php echo esc_html( $p['description'] ); ?></p>
								<?php endif; ?>
							</div>
						</div>
						<div class="product-buy">
							<strong class="price"><?php echo esc_html( Money::format( $p['price'], $p['currency'] ) ); ?></strong>
							<select class="input qty" id="qty-<?php echo esc_attr( $p['id'] ); ?>" data-qty title="<?php echo esc_attr( $quantity ); ?>" aria-label="<?php echo esc_attr( $quantity . ': ' . $p['name'] ); ?>">
								<?php for ( $q = 1; $q <= 10; $q++ ) : ?>
									<option value="<?php echo (int) $q; ?>"><?php echo (int) $q; ?></option>
								<?php endfor; ?>
							</select>
							<button class="btn" type="button" data-buy="<?php echo esc_attr( $p['id'] ); ?>"><?php echo esc_html( $fill( $c['buy'] ?? 'Buy' ) ); ?></button>
						</div>
					</article>
				<?php endforeach; ?>
			</div>
		</div>
	</div>
</section>
<script type="application/json" id="kit-shop"><?php echo View::json( $shop_data ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON with <, >, & and quotes escaped (View::json) ?></script>
