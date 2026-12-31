// The HTTP client the server uses for Meet Hour and Stripe (fetch). Tests replace it with a fake.

/** @type {typeof fetch} */
let current = (...args) => fetch(...args);

/** @returns {typeof fetch} */
function http() {
  return current;
}

function setHttp(/** @type {typeof fetch} */ f) {
  current = f;
}

module.exports = { http, setHttp };
