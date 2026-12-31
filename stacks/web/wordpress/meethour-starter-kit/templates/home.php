<?php
/**
 * Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
 * (use cases that sell or take gifts), the theme's two feature sections and "How it works".
 *
 * @package MeetHour\StarterKit
 *
 * @var array      $theme   The theme.
 * @var array      $useCase The use case.
 * @var string     $cta     Where the call to action goes.
 * @var array|null $shop    The shop panel, or null.
 */

use MeetHour\StarterKit\Icon;
use MeetHour\StarterKit\Kit;
use MeetHour\StarterKit\View;

defined( 'ABSPATH' ) || exit;

$t     = $theme;
$u     = $useCase;
$photo = preg_match( '#^https?://#', $t['photo'] ?? '' ) ? $t['photo'] : View::url( $t['photo'] ?? '' );
$fill  = fn ( $s, $extra = [] ) => Kit::fill( $s, $extra );
?>
<section class="hero" style="background-image: url(<?php echo esc_url( $photo ); ?>)">
	<div class="wrap">
		<?php if ( 'demo' === Kit::mode() ) : ?>
			<span class="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span>
		<?php endif; ?>
		<div class="kicker"><?php echo esc_html( $t['texts']['title'] ); ?></div>
		<h1><?php echo esc_html( $t['texts']['text1'] ); ?></h1>
		<p><?php echo esc_html( $t['texts']['text2'] ); ?></p>
		<div class="actions">
			<a class="btn" href="<?php echo esc_url( $cta ); ?>"><?php echo esc_html( $fill( $u['copy']['cta'] ) ); ?> →</a>
			<a class="btn secondary" href="#how">How it works</a>
		</div>
	</div>
</section>

<?php
if ( $shop ) {
	$shop_html = View::render(
		'partials/shop',
		[
			'shop'    => $shop,
			'compact' => false,
		]
	);
	echo $shop_html; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped in the partial
}
?>

<section class="section surface">
	<div class="wrap">
		<h2><?php echo esc_html( $t['texts']['features_title'] ); ?></h2>
		<p class="lead"><?php echo esc_html( $t['texts']['features_text'] ); ?></p>
		<div class="grid3">
			<?php foreach ( $t['texts']['features'] as $i => [ $item_title, $item_text ] ) : ?>
				<article class="card">
					<span class="ico"><?php echo Icon::svg( $t['featureIcons'][ $i ] ?? 'check' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- inline SVG from the bundled icon set ?></span>
					<h3><?php echo esc_html( $item_title ); ?></h3>
					<p class="muted"><?php echo esc_html( $item_text ); ?></p>
				</article>
			<?php endforeach; ?>
		</div>
	</div>
</section>

<section class="section" id="how">
	<div class="wrap">
		<h2>How it works</h2>
		<p class="lead"><?php echo esc_html( $u['summary'] ); ?></p>
		<div class="grid3">
			<?php foreach ( $u['copy']['steps'] as $i => [ $item_title, $item_text ] ) : ?>
				<article class="card">
					<span class="step-no"><?php echo (int) $i + 1; ?></span>
					<h3><?php echo esc_html( $fill( $item_title ) ); ?></h3>
					<p class="muted"><?php echo esc_html( $fill( $item_text ) ); ?></p>
				</article>
			<?php endforeach; ?>
		</div>
	</div>
</section>

<section class="section band">
	<div class="wrap">
		<h2><?php echo esc_html( $t['texts']['video_title'] ); ?></h2>
		<p class="lead"><?php echo esc_html( $t['texts']['video_text'] ); ?></p>
		<div class="grid3">
			<?php foreach ( $t['texts']['videofeatures'] as $i => [ $item_title, $item_text ] ) : ?>
				<article class="card">
					<span class="ico"><?php echo Icon::svg( $t['videoFeatureIcons'][ $i ] ?? 'video' ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- inline SVG from the bundled icon set ?></span>
					<h3><?php echo esc_html( $item_title ); ?></h3>
					<p><?php echo esc_html( $item_text ); ?></p>
				</article>
			<?php endforeach; ?>
		</div>
		<div class="cta-row" style="margin-top: 32px">
			<p style="margin: 0"><?php echo esc_html( $t['summary'] ); ?></p>
			<a class="btn" href="<?php echo esc_url( $cta ); ?>"><?php echo esc_html( $fill( $u['copy']['cta'] ) ); ?></a>
		</div>
	</div>
</section>
