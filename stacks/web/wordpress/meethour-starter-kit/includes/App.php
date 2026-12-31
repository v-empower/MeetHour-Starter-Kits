<?php

declare(strict_types=1);

namespace MeetHour\StarterKit;

use MeetHour\StarterKit\Http\HttpClient;
use MeetHour\StarterKit\Http\Request;
use MeetHour\StarterKit\Http\Response;
use MeetHour\StarterKit\Http\WpHttp;
use Throwable;

/**
 * The application: the routes (pages and kit API) and the answer for every request. Plugin::parse_request() calls
 * App::handle(Request::fromGlobals()) for the kit's paths; the tests call it with their own requests.
 */
final class App {

	private static ?HttpClient $http = null;

	private static ?Router $router = null;

	/** Tests: answer outgoing HTTP with a fake (null: the WordPress HTTP API again). */
	public static function useHttp( ?HttpClient $http ): void {
		self::$http   = $http;
		self::$router = null;
	}

	public static function http(): HttpClient {
		return self::$http ??= new WpHttp();
	}

	public static function service(): KitService {
		$http = self::http();

		return new KitService( new MeetHour( $http ), new Stripe( $http ), $http );
	}

	private static function router(): Router {
		if ( null === self::$router ) {
			$router = new Router();
			( new Pages() )->routes( $router );
			( new Api( self::service() ) )->routes( $router );
			self::$router = $router;
		}

		return self::$router;
	}

	public static function handle( Request $request ): Response {
		try {
			return self::router()->dispatch( $request ) ?? ( $request->isApi()
				? Response::json(
					[
						'error'   => 'not_found',
						'message' => 'No such kit API route.',
					],
					404
				)
				: Pages::notFound() );
		} catch ( KitError $e ) {
			return $e->response();
		} catch ( MeetHourError $e ) {
			// One line instead of a stack trace: these are answers from Meet Hour, not bugs in the kit.
			Log::warning( 'Meet Hour: ' . $e->getMessage() . ' (HTTP ' . $e->status . ( null !== $e->reason ? ', code ' . $e->reason : '' ) . ')' );

			return $e->response();
		} catch ( Throwable $e ) {
			Log::error( $e::class . ': ' . $e->getMessage() . ' at ' . $e->getFile() . ':' . $e->getLine() );

			return $request->isApi()
				? Response::json(
					[
						'error'   => 'server',
						'message' => 'Something went wrong. Please try again.',
					],
					500
				)
				: Pages::error();
		}
	}
}
