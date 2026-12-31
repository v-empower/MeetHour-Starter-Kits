<?php
/**
 * Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
 * assets/js/book.js loads the times or sessions and sends the booking.
 *
 * @package MeetHour\StarterKit
 *
 * @var string $flow    The use case's flow.
 * @var array  $copy    The booking texts.
 * @var string $heading The page heading.
 * @var array  $page    Page data (timezone, vars).
 */

use MeetHour\StarterKit\Kit;

defined( 'ABSPATH' ) || exit;

$fill   = fn ( $s, $extra = [] ) => Kit::fill( $s, $extra );
$picker = in_array( $flow, [ 'one_to_one', 'group', 'webinar' ], true );
?>
<div class="page"><div class="wrap">
	<div class="page-head"><div><h1><?php echo esc_html( $heading ); ?></h1><p class="muted" style="margin: 8px 0 0"><?php echo esc_html( $fill( $copy['intro'] ?? '' ) ); ?></p></div></div>
	<form id="book-form" class="<?php echo esc_attr( $picker ? 'layout-2' : '' ); ?>" novalidate>
		<?php if ( 'one_to_one' === $flow ) : ?>
			<section class="card" aria-labelledby="slots-title">
				<h2 id="slots-title" style="font-size: 20px"><?php echo esc_html( $fill( $copy['slots'] ?? '' ) ); ?></h2>
				<div class="days" role="group" aria-label="Day" data-days></div>
				<div data-slots><p class="muted">Loading…</p></div>
				<p class="muted" style="margin-top: 12px; font-size: 14px">Times in <?php echo esc_html( $page['timezone'] ); ?>.</p>
			</section>
		<?php elseif ( 'group' === $flow || 'webinar' === $flow ) : ?>
			<section class="card" aria-labelledby="sessions-title">
				<h2 id="sessions-title" style="font-size: 20px"><?php echo esc_html( $fill( $page['vars']['nounPlural'] ) ); ?></h2>
				<div data-sessions><p class="muted">Loading…</p></div>
			</section>
		<?php endif; ?>
		<section class="card" aria-label="Your details" data-details<?php echo $picker ? '' : ' style="max-width: 560px"'; ?>>
			<div class="field"><label for="name"><?php echo esc_html( $fill( $copy['name'] ?? 'Your name' ) ); ?></label><input class="input" id="name" name="name" autocomplete="name" required maxlength="60"></div>
			<div class="field"><label for="email"><?php echo esc_html( $fill( $copy['email'] ?? 'E-mail' ) ); ?></label><input class="input" id="email" name="email" type="email" autocomplete="email"<?php echo 'queue' !== $flow ? ' required' : ''; ?>></div>
			<?php if ( ! empty( $copy['notes'] ) ) : ?>
				<div class="field"><label for="notes"><?php echo esc_html( $fill( $copy['notes'] ) ); ?></label><textarea class="input" id="notes" name="notes" maxlength="500"></textarea></div>
			<?php endif; ?>
			<button class="btn" type="submit" style="width: 100%"><?php echo esc_html( $fill( $copy['submit'] ?? 'Book' ) ); ?></button>
		</section>
	</form>
</div></div>
