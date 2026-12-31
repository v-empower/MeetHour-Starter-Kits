// The HTTP client every outgoing call uses (Meet Hour, the demo token service, Stripe): Node's own fetch. Tests put a
// fake in its place with setFetch().
export type Fetch = typeof fetch;

let current: Fetch = (input, init) => fetch(input, init);

export function http(input: string, init: RequestInit): Promise<Response> {
  return current(input, init);
}

/** Tests replace the HTTP client; with no argument the real fetch is back. */
export function setFetch(f?: Fetch): void {
  current = f ?? ((input, init) => fetch(input, init));
}
