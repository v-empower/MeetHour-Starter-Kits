<?php
/**
 * The guest's meeting: assets/js/visit.js asks the kit API for a join token and embeds the Meet Hour meeting (or
 * shows the payment step while a paid booking is unpaid). Use cases that sell show the shop under the meeting.
 *
 * @package MeetHour\StarterKit
 *
 * @var array      $page Page data (vars, copy, payment step).
 * @var array|null $shop The shop panel, or null.
 */

use MeetHour\StarterKit\View;

defined( 'ABSPATH' ) || exit;
?>
<div class="page"><div class="wrap">
	<div id="visit"><p class="muted">Getting your <?php echo esc_html( $page['vars']['noun'] ); ?> ready…</p></div>
	<?php
	if ( $shop ) {
		$shop_html = View::render(
			'partials/shop',
			[
				'shop'    => $shop,
				'compact' => true,
			]
		);
		echo $shop_html; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in the partial
	}
	?>
</div></div>
