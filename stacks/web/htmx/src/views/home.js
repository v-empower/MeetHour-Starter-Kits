// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
// (use cases that sell or take gifts), the theme's two feature sections and "How it works".
import { fill, mode, theme, useCase } from '../lib/kit.js';
import { icon } from '../lib/icon.js';
import { html, raw } from './html.js';
import { layout } from './layout.js';
import { shopPanel } from './shop.js';

/** @param {{ shop: (import('./shop.js').Shop & { status?: import('./shop.js').ShopStatus }) | null }} o */
export function homePage({ shop }) {
  const t = theme();
  const u = useCase();
  const photo = /^https?:\/\//.test(t.photo ?? '') ? t.photo : `/${String(t.photo ?? '').replace(/^\/+/, '')}`;
  const cta = u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host';
  return layout({
    body: html`<section class="hero" style="background-image: url(${photo})">
  <div class="wrap">
    ${mode() === 'demo' && html`<span class="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span>`}
    <div class="kicker">${t.texts.title}</div>
    <h1>${t.texts.text1}</h1>
    <p>${t.texts.text2}</p>
    <div class="actions">
      <a class="btn" href="${cta}">${fill(u.copy.cta)} →</a>
      <a class="btn secondary" href="#how">How it works</a>
    </div>
  </div>
</section>
${shop && shopPanel(shop, { compact: false, status: shop.status })}
<section class="section surface">
  <div class="wrap">
    <h2>${t.texts.features_title}</h2>
    <p class="lead">${t.texts.features_text}</p>
    <div class="grid3">
      ${t.texts.features.map(([title, text], i) => html`<article class="card">
        <span class="ico">${raw(icon(t.featureIcons?.[i] ?? 'check'))}</span>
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
      ${u.copy.steps.map(([title, text], i) => html`<article class="card">
        <span class="step-no">${i + 1}</span>
        <h3>${fill(title)}</h3>
        <p class="muted">${fill(text)}</p>
      </article>`)}
    </div>
  </div>
</section>
<section class="section band">
  <div class="wrap">
    <h2>${t.texts.video_title}</h2>
    <p class="lead">${t.texts.video_text}</p>
    <div class="grid3">
      ${t.texts.videofeatures.map(([title, text], i) => html`<article class="card">
        <span class="ico">${raw(icon(t.videoFeatureIcons?.[i] ?? 'video'))}</span>
        <h3>${title}</h3>
        <p>${text}</p>
      </article>`)}
    </div>
    <div class="cta-row" style="margin-top: 32px">
      <p style="margin: 0">${t.summary}</p>
      <a class="btn" href="${cta}">${fill(u.copy.cta)}</a>
    </div>
  </div>
</section>`,
  });
}
