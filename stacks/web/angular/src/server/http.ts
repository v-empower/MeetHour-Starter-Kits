// The server's HTTP client for the Meet Hour and Stripe calls. Tests replace it (setFetch in meethour.ts).
type Fetch = typeof fetch;

let fetcher: Fetch = (...args) => fetch(...args);

export function setHttp(f: Fetch): void {
  fetcher = f;
}

export function http(input: string, init: RequestInit): Promise<Response> {
  return fetcher(input, init);
}
