<?php
/**
 * Outgoing HTTP with the WordPress HTTP API.
 *
 * @package MeetHour\StarterKit
 */

declare(strict_types=1);

namespace MeetHour\StarterKit\Http;

/**
 * HTTP through wp_remote_request() (Meet Hour, Stripe, the kit's own webhook receiver), so a site's proxy settings and
 * the http_request_args filters apply.
 */
final class WpHttp implements HttpClient {

	/**
	 * Send a request and wait for the answer.
	 *
	 * @param string                                                $method  HTTP method.
	 * @param string                                                $url     Full URL.
	 * @param array<string, string>                                 $headers Request headers.
	 * @param string|null                                           $body    Raw body.
	 * @param array{connectTimeout?: int, timeout?: int, verify?: bool} $options Timeouts and TLS check.
	 *
	 * @throws HttpUnreachable When the server cannot be reached.
	 */
	public function send( string $method, string $url, array $headers = [], ?string $body = null, array $options = [] ): HttpResponse {
		$args = [
			'method'      => strtoupper( $method ),
			'headers'     => $headers,
			'timeout'     => $options['timeout'] ?? 20,
			'redirection' => 0,
			'sslverify'   => $options['verify'] ?? true,
		];
		if ( null !== $body ) {
			$args['body'] = $body;
		}
		$response = wp_remote_request( $url, $args );
		if ( is_wp_error( $response ) ) {
			$message = $response->get_error_message();
			throw new HttpUnreachable( '' !== $message ? $message : 'The server could not be reached.' );
		}

		return new HttpResponse( (int) wp_remote_retrieve_response_code( $response ), (string) wp_remote_retrieve_body( $response ) );
	}
}
