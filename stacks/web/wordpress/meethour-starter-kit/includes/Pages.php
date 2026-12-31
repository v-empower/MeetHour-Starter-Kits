<?php

declare(strict_types=1);

namespace MeetHour\StarterKit;

use MeetHour\StarterKit\Http\Request;
use MeetHour\StarterKit\Http\Response;

/**
 * The kit's pages: home (theme photo and texts), booking, waiting room, the embedded meeting and the host dashboard,
 * with the use case's features: the payment step (paid bookings), the shop (products), Observe silently (quality
 * review). Each page gets its texts here; assets/js/*.js does the rest with the kit API. WordPress serves them at
 * these paths through the plugin's rewrite rules (Plugin.php).
 */
final class Pages {

	public function routes( Router $r ): void {
		$r->get( '/', $this->home( ... ) );
		$r->get( '/book', $this->book( ... ) );
		$r->get( '/visit/{id}/waiting', $this->waiting( ... ) );
		$r->get( '/visit/{id}', $this->visit( ... ) );
		$r->get( '/host', $this->host( ... ) );
		$r->get( '/host/session/{id}', $this->hostSession( ... ) );
		$r->get( '/host/session/{id}/observe', $this->hostObserve( ... ) );
		// The theme photos at /themes/<key>.jpg, the path the catalog and GET /api/kit/config name (mobile apps load
		// photoUrl). The pages themselves link the plugin's file directly (View::url).
		$r->get( '/themes/{file:[A-Za-z0-9_-]+\.jpg}', $this->photo( ... ) );
	}

	private function photo( Request $request, array $p ): Response {
		$file = Kit::$base . '/themes/' . basename( $p['file'] );
		if ( ! is_file( $file ) ) {
			return self::notFound();
		}

		return new Response(
			(string) file_get_contents( $file ), // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- a theme photo of the plugin
			200,
			[
				'Content-Type'           => 'image/jpeg',
				'Cache-Control'          => 'public, max-age=86400',
				'X-Content-Type-Options' => 'nosniff',
			]
		);
	}

	private function home(): Response {
		$u    = Kit::useCase();
		$shop = self::shop();

		return self::html(
			'home',
			[
				'theme'   => Kit::theme(),
				'useCase' => $u,
				'cta'     => 'queue' === $u['flow'] || in_array( 'book', $u['pages'], true ) ? '/book' : '/host',
				'shop'    => $shop,
			],
			[ 'scripts' => $shop ? [ 'js/shop.js' ] : [] ]
		);
	}

	private function book(): Response {
		$u    = Kit::useCase();
		$page = [
			'flow'     => $u['flow'],
			'copy'     => $u['copy']['book'],
			'vars'     => Kit::vars(),
			'timezone' => Kit::timezone(),
		];

		return self::html(
			'book',
			[
				'flow'    => $u['flow'],
				'copy'    => $u['copy']['book'],
				'heading' => Kit::fill( 'queue' === $u['flow'] ? $u['copy']['cta'] : $u['copy']['book']['title'] ),
				'page'    => $page,
			],
			[
				'title'   => 'Book',
				'page'    => $page,
				'scripts' => [ 'js/book.js' ],
			]
		);
	}

	private function waiting( Request $request, array $p ): Response {
		$u    = Kit::useCase();
		$copy = array_merge(
			$u['copy']['waiting'],
			[
				'done'     => $u['copy']['book']['done'] ?? '',
				'doneText' => $u['copy']['book']['doneText'] ?? '',
			]
		);
		// Demo mode schedules nothing ahead (the demo meeting is made at the first join): the confirmation says so.
		$demoNote = Kit::mode() === 'demo' ? ( $u['copy']['demo']['booked'] ?? null ) : null;
		$page     = [
			'id'       => $p['id'],
			'admit'    => (bool) $u['admit'],
			'flow'     => $u['flow'],
			'copy'     => $copy,
			'vars'     => Kit::vars(),
			'timezone' => Kit::timezone(),
			'demoNote' => $demoNote,
			...self::payPage(),
		];

		return self::html(
			'waiting',
			[],
			[
				'title'   => 'Waiting room',
				'page'    => $page,
				'scripts' => [ 'js/waiting.js' ],
			]
		);
	}

	private function visit( Request $request, array $p ): Response {
		$shop = self::shop();
		$page = [
			'id'       => $p['id'],
			'role'     => 'guest',
			'copy'     => Kit::useCase()['copy']['visit'],
			'vars'     => Kit::vars(),
			'timezone' => Kit::timezone(),
			...self::payPage(),
		];

		return self::html(
			'visit',
			[
				'page' => $page,
				'shop' => $shop,
			],
			[
				'title'   => 'Video call',
				'page'    => $page,
				'scripts' => [ 'js/visit.js', ...( $shop ? [ 'js/shop.js' ] : [] ) ],
			]
		);
	}

	private function host(): Response {
		$u    = Kit::useCase();
		$c    = Kit::theme()['colors'];
		$plan = (string) ( $u['plan'] ?? 'developer' );
		$page = [
			'title'          => Kit::fill( $u['copy']['host']['title'] ),
			'flow'           => $u['flow'],
			'admit'          => (bool) $u['admit'],
			'copy'           => $u['copy']['host'],
			'vars'           => Kit::vars(),
			'timezone'       => Kit::timezone(),
			'hint'           => Kit::mode() === 'demo' ? Kit::hostCode() : null,
			'hostLabel'      => $u['hostLabel'],
			'guestLabel'     => $u['guestLabel'],
			'session'        => $u['session'],
			'live'           => Kit::mode() === 'live',
			'colors'         => [
				'primary' => $c['primary'],
				'dark'    => $c['dark'],
				'accent'  => $c['accent'],
			],
			// Use case features: the plan badge (webinar plan), payments on bookings, the Orders tab, Observe silently.
			'plan'           => $plan,
			'planBadge'      => 'webinar' === $plan ? ( $u['copy']['plan']['webinar'] ?? null ) : null,
			'paidBookings'   => Kit::paidBookings(),
			'pay'            => $u['copy']['pay'] ?? null,
			'payProvider'    => Kit::payment() ? Kit::paymentProvider() : null,
			'shop'           => Kit::products() ? ( $u['copy']['shop'] ?? null ) : null,
			'observer'       => ! empty( $u['observer'] ) ? ( $u['copy']['observer'] ?? null ) : null,
			// Live mode: sessions whose Meet Hour meeting is scheduled say so.
			'scheduledLabel' => $u['copy']['demo']['scheduled'] ?? 'Scheduled on Meet Hour',
		];

		return self::html(
			'host',
			[],
			[
				'title'   => 'Host dashboard',
				'page'    => $page,
				'scripts' => [ 'js/host.js' ],
			]
		);
	}

	private function hostSession( Request $request, array $p ): Response {
		$page = [
			'id'        => $p['id'],
			'role'      => 'host',
			'hostLabel' => Kit::useCase()['hostLabel'],
			'vars'      => Kit::vars(),
			'copy'      => (object) [],
		];

		return self::html(
			'host-session',
			[],
			[
				'title'   => 'Host',
				'page'    => $page,
				'scripts' => [ 'js/visit.js' ],
			]
		);
	}

	/** The host's silent observer view of a session (use cases with observer: true). */
	private function hostObserve( Request $request, array $p ): Response {
		$u = Kit::useCase();
		if ( empty( $u['observer'] ) ) {
			return self::notFound();
		}
		$page = [
			'id'        => $p['id'],
			'role'      => 'observer',
			'hostLabel' => $u['hostLabel'],
			'vars'      => Kit::vars(),
			'copy'      => (object) [],
			'observer'  => $u['copy']['observer'] ?? [],
			'icons'     => [ 'observer' => Icon::svg( 'eye-off', 20 ) ],
		];

		return self::html(
			'host-session',
			[],
			[
				'title'   => $page['observer']['title'] ?? 'Observing',
				'page'    => $page,
				'scripts' => [ 'js/visit.js' ],
			]
		);
	}

	/** Unknown page: the themed "not found". */
	public static function notFound(): Response {
		return self::html( '404', [], [ 'title' => 'Not found' ], 404 );
	}

	/** Something broke while rendering a page. */
	public static function error(): Response {
		return Response::html(
			'<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Something went wrong</title></head>'
			. '<body style="font-family:system-ui,sans-serif;padding:40px"><h1>Something went wrong</h1><p>Please try again in a moment.</p>'
			. '<p><a href="/">Back to home</a></p></body></html>',
			500
		);
	}

	private static function html( string $template, array $vars, array $frame, int $status = 200 ): Response {
		return Response::html( View::page( $template, $vars, $frame ), $status );
	}

	/** What the waiting room and the meeting page need for the payment step (paid bookings). */
	private static function payPage(): array {
		$u = Kit::useCase();

		return Kit::paidBookings()
			? [
				'pay'      => $u['copy']['pay'] ?? [],
				'payments' => Kit::payments(),
				'icons'    => [ 'pay' => Icon::svg( 'credit-card', 22 ) ],
			]
			: [
				'pay'      => null,
				'payments' => null,
			];
	}

	/** The shop panel (payment.mode "products": live shopping, fundraising), or null. */
	private static function shop(): ?array {
		$products = Kit::products();
		if ( ! $products ) {
			return null;
		}
		$u = Kit::useCase();

		return [
			'products' => $products,
			'copy'     => $u['copy']['shop'] ?? [],
			'pay'      => $u['copy']['pay'] ?? [],
			'provider' => Kit::paymentProvider(),
			'vars'     => Kit::vars(),
		];
	}
}
