// The HTTP client every outgoing call uses (Meet Hour, the demo token service, Stripe): Node's own fetch. Tests swap it
// with Test.createTestingModule(...).overrideProvider(FETCH).useValue(fakeFetch).
export const FETCH = Symbol('FETCH');
export type Fetch = typeof fetch;
export const fetchProvider = { provide: FETCH, useValue: (input: Parameters<Fetch>[0], init?: Parameters<Fetch>[1]) => fetch(input, init) };
export const USER_AGENT = 'meethour-starter-kit-nestjs/1.1';
