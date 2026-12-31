# Shopify app: not offered as a starter kit yet

A Shopify app runs only inside a Shopify store. To build and run one you need a Shopify Partner account, a development
store, the app's API key and secret, and the Shopify CLI (which opens a tunnel so the store can reach the app). This
repository's CI has none of these, so a Shopify kit could not be verified the way every other kit is: tests,
`docker compose up`, the smoke test for all 18 use cases, every theme. It is listed as **parked**.

What works today:
- Run any available web kit (Next.js, Nuxt, SvelteKit, Laravel, ...) on its own domain and link to it from your store
  (a menu link, a product page button, or an app block that opens it).
- Or scaffold a Shopify app with `shopify app init` and embed the kit's pages: the kit API (`/api/kit/*`) and the
  Meet Hour client in any web kit are plain HTTPS and JSON, so they move into a Shopify app's backend unchanged.
  People still join as app users (Generate JWT with your own user id), never as Meet Hour contacts.
