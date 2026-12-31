<?php
/**
 * Page frame: theme colours (light and dark), header with the brand and links, footer with credits (no "Video
 * meetings by Meet Hour" line for white-label kits), the page data for assets/js (#kit-data) and the scripts.
 * Kit pages are documents of their own (kit.css), not pages of the active WordPress theme.
 *
 * @package MeetHour\StarterKit
 *
 * @var string        $content     The page's own template, rendered.
 * @var string|null   $title       Tab title before the app name.
 * @var string        $appName     App name.
 * @var string        $description Meta description.
 * @var string        $themeCss    The theme's CSS variables.
 * @var array         $kitTheme    The theme.
 * @var array         $kitUseCase  The use case.
 * @var string        $mode        demo or live.
 * @var bool          $bookLink    Whether the header links /book.
 * @var string        $bookLabel   The booking link's text.
 * @var mixed         $page        Data for the scripts, or null.
 * @var array<string> $scripts     assets/ paths loaded after js/kit.js.
 */

use MeetHour\StarterKit\Icon;
use MeetHour\StarterKit\View;

defined( 'ABSPATH' ) || exit;
?>
<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title><?php echo esc_html( ! empty( $title ) ? $title . ' · ' . $appName : $appName ); ?></title>
	<meta name="description" content="<?php echo esc_attr( $description ); ?>">
	<?php // Light by default, dark with the system setting, and the switch's choice (data-scheme) over both. ?>
	<style><?php echo $themeCss; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- CSS variables made from validated hex colours (Theme::css) ?></style>
	<script>try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}</script>
	<link rel="stylesheet" href="<?php echo esc_url( View::asset( 'css/kit.css' ) ); ?>"><?php // phpcs:ignore WordPress.WP.EnqueuedResources.NonEnqueuedStylesheet -- a page of its own, outside the theme ?>
	<?php do_action( 'meethour_starter_kit_head' ); ?>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="header">
	<div class="wrap">
		<a href="/" class="brand" aria-label="<?php echo esc_attr( $appName ); ?>, home">
			<span class="brand-mark">
			<?php
			if ( ! empty( $kitTheme['logo'] ) ) :
				?>
				<img src="<?php echo esc_url( $kitTheme['logo'] ); ?>" alt="">
				<?php
			else :
				echo Icon::svg( $kitTheme['icon'] ?? 'video', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- inline SVG from the bundled icon set
			endif;
			?>
			</span>
			<span class="brand-name"><?php echo esc_html( $appName ); ?></span>
		</a>
		<nav class="nav" aria-label="Main">
			<a href="/#how" class="hide-sm">How it works</a>
			<?php if ( $bookLink ) : ?>
				<a href="/book"><?php echo esc_html( $bookLabel ); ?></a>
			<?php endif; ?>
			<a href="/host"><?php echo esc_html( $kitUseCase['hostLabel'] ); ?></a>
			<button type="button" class="icon-btn" data-theme-toggle aria-label="Use dark mode" title="Use dark mode"><span aria-hidden="true">☾</span></button>
		</nav>
	</div>
</header>
<main id="main"><?php echo $content; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- the page template, escaped where it was rendered ?></main>
<footer class="footer">
	<div class="wrap">
		<span>© <?php echo esc_html( gmdate( 'Y' ) . ' ' . $appName . ( 'demo' === $mode ? ' · Demo mode' : '' ) ); ?></span>
		<?php // White-label kits name no video provider on their own pages. ?>
		<?php if ( empty( $kitUseCase['whiteLabel'] ) ) : ?>
			<span>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>
		<?php else : ?>
			<span>Photo: Unsplash</span>
		<?php endif; ?>
	</div>
</footer>
<?php if ( null !== $page ) : ?>
<script type="application/json" id="kit-data"><?php echo View::json( $page ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON with <, >, & and quotes escaped (View::json) ?></script>
<?php endif; ?>
<script src="<?php echo esc_url( View::asset( 'js/kit.js' ) ); ?>"></script><?php // phpcs:ignore WordPress.WP.EnqueuedResources.NonEnqueuedScript -- a page of its own, outside the theme ?>
<?php foreach ( $scripts as $script ) : ?>
<script src="<?php echo esc_url( View::asset( $script ) ); ?>"></script><?php // phpcs:ignore WordPress.WP.EnqueuedResources.NonEnqueuedScript -- a page of its own, outside the theme ?>
<?php endforeach; ?>
<?php do_action( 'meethour_starter_kit_footer' ); ?>
</body>
</html>
