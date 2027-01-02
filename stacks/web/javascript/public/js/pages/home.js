// Home: the theme's banner photo and texts (the same as the Meet Hour dashboard theme), the use case's call to action,
// the shop (use cases that sell or take gifts), the theme's two feature sections and "How it works".
import { config, fill, html, icon, show, vars } from '../kit.js';
import { frame } from '../layout.js';
import { mountShop } from '../shop.js';

export async function start() {
  const kit = await config();
  frame(kit);
  const t = kit.theme;
  const u = kit.useCase;
  const f = (/** @type {string} */ s) => fill(s, vars(kit));
  // The photo: a theme photo served by this kit (/themes/clinic.jpg), or a full URL (My brand).
  const photo = /^https?:\/\//.test(t.photo || '') ? t.photo : `/${String(t.photo || '').replace(/^\/+/, '')}`;
  // The call to action books (or joins the queue); use cases without a booking page start from the host dashboard.
  const cta = u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host';
  const sells = kit.payments?.mode === 'products';

  const main = /** @type {Element} */ (document.getElementById('main'));
  show(main, html`
    <section class="hero" style="background-image: url(${photo})">
      <div class="wrap">
        ${kit.mode === 'demo' ? html`<span class="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span>` : null}
        <div class="kicker">${t.texts.title}</div>
        <h1>${t.texts.text1}</h1>
        <p>${t.texts.text2}</p>
        <div class="actions">
          <a class="btn" href="${cta}">${f(u.copy.cta)} →</a>
          <a class="btn secondary" href="#how">How it works</a>
        </div>
      </div>
    </section>

    ${sells ? html`<div data-shop-root></div>` : null}

    <section class="section surface">
      <div class="wrap">
        <h2>${t.texts.features_title}</h2>
        <p class="lead">${t.texts.features_text}</p>
        <div class="grid3">
          ${t.texts.features.map((/** @type {string[]} */ [title, text], /** @type {number} */ i) => html`<article class="card">
            <span class="ico">${icon(t.featureIcons[i] ?? 'check')}</span>
            <h3>${title}</h3>
            <p class="muted">${text}</p>
          </article>`)}
        </div>
      </div>
    </section>

    <section class="section" id="how">
      <div class="wrap">
        <h2>How it works</h2>
        <p class="lead">${u.summary}</p>
        <div class="grid3">
          ${u.copy.steps.map((/** @type {string[]} */ [title, text], /** @type {number} */ i) => html`<article class="card">
            <span class="step-no">${i + 1}</span>
            <h3>${f(title)}</h3>
            <p class="muted">${f(text)}</p>
          </article>`)}
        </div>
      </div>
    </section>

    <section class="section band">
      <div class="wrap">
        <h2>${t.texts.video_title}</h2>
        <p class="lead">${t.texts.video_text}</p>
        <div class="grid3">
          ${t.texts.videofeatures.map((/** @type {string[]} */ [title, text], /** @type {number} */ i) => html`<article class="card">
            <span class="ico">${icon(t.videoFeatureIcons[i] ?? 'video')}</span>
            <h3>${title}</h3>
            <p>${text}</p>
          </article>`)}
        </div>
        <div class="cta-row" style="margin-top: 32px">
          <p style="margin: 0">${t.summary}</p>
          <a class="btn" href="${cta}">${f(u.copy.cta)}</a>
        </div>
      </div>
    </section>`);

  // The shop loads its products from the kit API (GET /api/kit/products).
  const shop = main.querySelector('[data-shop-root]');
  if (shop) await mountShop(shop, kit);
}
