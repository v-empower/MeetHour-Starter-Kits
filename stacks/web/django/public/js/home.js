// Home: the shop (live shopping products, fundraising gifts) under the banner, for use cases that sell.
(function () {
  'use strict';
  const page = window.Kit.data(); // { shop: { copy, pay, provider, iconSvg } }
  const el = document.querySelector('[data-shop]');
  if (el && page.shop) el.replaceWith(window.Kit.shop(page.shop));
})();
