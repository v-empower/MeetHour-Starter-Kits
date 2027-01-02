// The HTTP client the server uses for Meet Hour and Stripe (fetch). Tests replace it with a fake.

/** @type {typeof fetch} */
let current = (...args) => fetch(...args);

/** @returns {typeof fetch} */
export function http() {
  return current;
}

export function setHttp(/** @type {typeof fetch} */ f) {
  current = f;
}
