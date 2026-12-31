<?php

declare(strict_types=1);

namespace MeetHour\StarterKit\Http;

/**
 * Outgoing HTTP (Meet Hour, Stripe, the kit's own webhook receiver). The plugin uses WpHttp (the WordPress HTTP API); the tests use a fake
 * that records every request and answers it, so nothing leaves the machine.
 */
interface HttpClient {

	/**
	 * @param  array<string, string>  $headers
	 * @param  array{connectTimeout?: int, timeout?: int, verify?: bool}  $options
	 *
	 * @throws HttpUnreachable when the server cannot be reached
	 */
	public function send( string $method, string $url, array $headers = [], ?string $body = null, array $options = [] ): HttpResponse;
}
