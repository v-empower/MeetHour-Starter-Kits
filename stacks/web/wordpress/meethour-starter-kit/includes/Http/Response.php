<?php

declare(strict_types=1);

namespace MeetHour\StarterKit\Http;

/** An answer: status, headers, Set-Cookie lines and body. */
final class Response {

	/** @var list<string> */
	public array $cookies = [];

	/** @param array<string, string> $headers */
	public function __construct( public string $body = '', public int $status = 200, public array $headers = [] ) {}

	/** JSON, never cached (every kit API answer). */
	public static function json( mixed $data, int $status = 200 ): self {
		$body = (string) wp_json_encode( $data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION | JSON_THROW_ON_ERROR );

		return new self(
			$body,
			$status,
			[
				'Content-Type'  => 'application/json',
				'Cache-Control' => 'no-store',
			]
		);
	}

	public static function html( string $html, int $status = 200 ): self {
		return new self(
			$html,
			$status,
			[
				'Content-Type'           => 'text/html; charset=utf-8',
				'X-Content-Type-Options' => 'nosniff',
			]
		);
	}

	/** Add a cookie (path /). */
	public function cookie( string $name, string $value, int $maxAge, bool $secure = false, bool $httpOnly = true, string $sameSite = 'Lax' ): self {
		$parts = [ $name . '=' . rawurlencode( $value ), 'Expires=' . gmdate( 'D, d M Y H:i:s \G\M\T', time() + $maxAge ), 'Max-Age=' . $maxAge, 'Path=/' ];
		if ( $secure ) {
			$parts[] = 'Secure';
		}
		if ( $httpOnly ) {
			$parts[] = 'HttpOnly';
		}
		$parts[]         = 'SameSite=' . $sameSite;
		$this->cookies[] = implode( '; ', $parts );

		return $this;
	}

	/** Remove a cookie from the browser. */
	public function forgetCookie( string $name ): self {
		$this->cookies[] = $name . '=deleted; Expires=Thu, 01 Jan 1970 00:00:01 GMT; Max-Age=0; Path=/; HttpOnly; SameSite=Lax';

		return $this;
	}

	public function send(): void {
		http_response_code( $this->status );
		foreach ( $this->headers as $name => $value ) {
			header( $name . ': ' . $value );
		}
		foreach ( $this->cookies as $cookie ) {
			header( 'Set-Cookie: ' . $cookie, false );
		}
		echo $this->body; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- JSON, a photo, or a page escaped where it was rendered
	}

	/** The body as JSON (tests). */
	public function data(): mixed {
		return json_decode( $this->body, true );
	}
}
