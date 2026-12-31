<?php

declare(strict_types=1);

namespace MeetHour\StarterKit;

use MeetHour\StarterKit\Http\Request;
use MeetHour\StarterKit\Http\Response;

/**
 * The kit API (contract/kit-api.md, 1.1) under /api/kit, and the Meet Hour and Stripe webhook receivers. Every answer
 * is JSON and never cached; the logic is in KitService.
 */
final class Api {

	public function __construct( private readonly KitService $kit ) {}

	public function routes( Router $r ): void {
		$r->get( '/api/kit/health', $this->health( ... ) );
		$r->get( '/api/kit/config', $this->config( ... ) );
		$r->get( '/api/kit/slots', fn ( Request $q ) => Response::json( $this->kit->slots( $q->query( 'date' ) ?? '' ) ) );
		$r->get( '/api/kit/sessions', fn () => Response::json( $this->kit->sessions() ) );
		$r->post( '/api/kit/bookings', fn ( Request $q ) => Response::json( $this->kit->createBooking( $q->json() ), 201 ) );
		$r->get( '/api/kit/bookings/{id}', fn ( Request $q, array $p ) => Response::json( $this->kit->getBooking( $p['id'], self::bookingToken( $q ) ) ) );
		$r->post( '/api/kit/bookings/{id}/checkin', fn ( Request $q, array $p ) => Response::json( $this->kit->checkin( $p['id'], self::bookingToken( $q ) ) ) );
		$r->post( '/api/kit/bookings/{id}/join', fn ( Request $q, array $p ) => Response::json( $this->kit->join( $p['id'], self::bookingToken( $q ) ) ) );
		$r->post( '/api/kit/bookings/{id}/pay', fn ( Request $q, array $p ) => Response::json( $this->kit->pay( $p['id'], self::bookingToken( $q ), $q->json()['returnUrl'] ?? null, self::origin( $q ) ) ) );
		$r->get( '/api/kit/products', fn ( Request $q ) => Response::json( $this->kit->products( self::origin( $q ) ) ) );
		$r->post( '/api/kit/orders', fn ( Request $q ) => Response::json( $this->kit->createOrder( $q->json(), self::origin( $q ) ), 201 ) );
		$r->get( '/api/kit/orders/{id}', fn ( Request $q, array $p ) => Response::json( $this->kit->getOrder( $p['id'], $q->header( 'X-Order-Token' ) ) ) );

		$r->post( '/api/kit/host/login', $this->hostLogin( ... ) );
		$r->post( '/api/kit/host/logout', fn () => Response::json( [ 'ok' => true ] )->forgetCookie( 'kit_host' ) );
		// Host endpoints: the kit_host cookie (web) or X-Host-Code (mobile); 401 host_auth otherwise.
		$host = true;
		$r->get( '/api/kit/host/overview', fn () => Response::json( $this->kit->overview() ), $host );
		$r->post( '/api/kit/host/sessions', fn ( Request $q ) => Response::json( $this->kit->createSession( $q->json() ), 201 ), $host );
		$r->post( '/api/kit/host/bookings/{id}/admit', fn ( Request $q, array $p ) => Response::json( $this->kit->admit( $p['id'] ) ), $host );
		$r->post( '/api/kit/host/sessions/{id}/join', fn ( Request $q, array $p ) => Response::json( $this->kit->hostJoin( $p['id'], $q->json()['name'] ?? null ) ), $host );
		$r->post( '/api/kit/host/sessions/{id}/observe', fn ( Request $q, array $p ) => Response::json( $this->kit->hostObserve( $p['id'], $q->json()['name'] ?? null ) ), $host );
		$r->get( '/api/kit/host/contacts', fn () => Response::json( $this->kit->hostContacts() ), $host );
		$r->get( '/api/kit/host/recordings', fn () => Response::json( $this->kit->hostRecordings() ), $host );
		$r->post( '/api/kit/host/webhook-test', $this->webhookTest( ... ), $host );
		$r->get( '/api/kit/host/conference', $this->conference( ... ), $host );
		$r->post( '/api/kit/host/conference', fn ( Request $q ) => Response::json( [ 'settings' => Conference::present( Conference::saveHostChoice( $q->json() ) ) ] ), $host );
		$r->post( '/api/kit/host/conference/reset', fn () => Response::json( [ 'settings' => Conference::present( Conference::resetHostChoice() ) ] ), $host );
		$r->add( 'ANY', '/api/kit/host/{any:.*}', self::notFound( ... ), $host );

		$r->post( '/api/webhooks/meethour', fn ( Request $q ) => Response::json( $this->kit->receiveWebhook( $q->body, $q->header( 'X-Signature' ) ) ) );
		$r->post( '/api/webhooks/stripe', fn ( Request $q ) => Response::json( $this->kit->receiveStripeWebhook( $q->body, $q->header( 'Stripe-Signature' ) ) ) );
		$r->add( 'ANY', '/api/{any:.*}', self::notFound( ... ) );
	}

	private function health(): Response {
		return Response::json(
			[
				'ok'      => true,
				'mode'    => Kit::mode(),
				'theme'   => Kit::theme()['key'],
				'useCase' => Kit::useCase()['key'],
				'version' => Kit::catalog()['version'],
			]
		);
	}

	private function config( Request $request ): Response {
		$theme    = Kit::theme();
		$photo    = (string) ( $theme['photo'] ?? '' );
		$photoUrl = preg_match( '#^https?://#', $photo ) ? $photo : self::origin( $request ) . '/' . ltrim( $photo, '/' );

		return Response::json(
			[
				'mode'         => Kit::mode(),
				'appName'      => Kit::appName(),
				'theme'        => [
					...$theme,
					'photoUrl' => $photoUrl,
				],
				'useCase'      => Kit::useCase(),
				// my-brand kits: the brand as used (KIT_BRAND_* over kit.config.json "brand"); other themes: null.
				'brand'        => 'my-brand' === $theme['key'] ? [
					'name'   => $theme['name'],
					'logo'   => $theme['logo'] ?? null,
					'colors' => $theme['colors'],
				] : null,
				'conference'   => [ 'domain' => Kit::domain() ],
				'hostCodeHint' => Kit::mode() === 'demo' ? Kit::hostCode() : null,
				'timezone'     => Kit::timezone(),
				// { provider: stripe|test, mode: booking|products, price, currency, label }, or null (no payments).
				'payments'     => Kit::payments(),
			]
		);
	}

	private function hostLogin( Request $request ): Response {
		if ( self::tooManyTries( $request ) ) {
			return Response::json(
				[
					'error'   => 'too_many',
					'message' => 'Too many tries. Please wait a minute and try again.',
				],
				429
			);
		}
		$code = $request->json()['code'] ?? '';
		if ( ! KitService::hostAllowed( is_scalar( $code ) ? (string) $code : '', null ) ) {
			throw new KitError( 'host_auth', 'That host code is not right.', 401 );
		}
		// httpOnly, SameSite=Lax, 12 hours; the value is a hash of the host code, never the code itself. Secure on
		// HTTPS (also behind a proxy when KIT_PUBLIC_URL is https).
		$secure = $request->isSecure() || str_starts_with( Kit::publicUrl(), 'https://' );

		return Response::json( [ 'ok' => true ] )->cookie( 'kit_host', KitService::hostCookieValue(), 12 * 3600, $secure );
	}

	/** At most 30 sign-in tries a minute from one address. */
	private static function tooManyTries( Request $request ): bool {
		$minute = intdiv( Time::nowMs(), 60_000 );
		$key    = 'login-tries:' . hash( 'sha256', $request->ip() ) . ':' . $minute;

		return Store::transaction(
			function () use ( $key, $minute ) {
				Store::run( "DELETE FROM settings WHERE key LIKE 'login-tries:%' AND key NOT LIKE ?", [ '%:' . $minute ] );
				$tries = (int) Store::setting( $key, 0 ) + 1;
				Store::putSetting( $key, $tries );

				return $tries > 30;
			}
		);
	}

	private function webhookTest( Request $request ): Response {
		// This server's own address (the port it listens on, not the one a proxy or Docker maps), with the Host the
		// browser used, so name-based servers route it to this app.
		$port     = (int) ( $request->server['SERVER_PORT'] ?? 80 );
		$receiver = ( $request->isSecure() ? 'https' : 'http' ) . '://127.0.0.1:' . $port . '/api/webhooks/meethour';

		return Response::json( $this->kit->webhookTest( $receiver, $request->header( 'Host' ) ) );
	}

	private function conference(): Response {
		$catalog = Kit::catalog()['conference'];

		return Response::json(
			[
				'settings'      => Conference::present( Conference::settings() ),
				'toolbar'       => $catalog['toolbar'],
				'configOptions' => $catalog['configOptions'],
				'mode'          => Kit::mode(),
			]
		);
	}

	private static function notFound(): Response {
		return Response::json(
			[
				'error'   => 'not_found',
				'message' => 'No such kit API route.',
			],
			404
		);
	}

	private static function bookingToken( Request $request ): ?string {
		return $request->header( 'X-Booking-Token' ) ?? Kit::first( $request->query( 'token' ), null );
	}

	/** KIT_PUBLIC_URL, else the address the request came in on. */
	private static function origin( Request $request ): string {
		return Kit::first( Kit::publicUrl(), $request->origin() );
	}
}
