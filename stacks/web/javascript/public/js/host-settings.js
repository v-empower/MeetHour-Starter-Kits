// The host dashboard's Meeting settings tab: this kit's meeting look and behaviour, in Meet Hour's own terms.
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, merged on top of your account's settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is
//    on; otherwise your account's saved Config Settings apply).
// GET /api/kit/host/conference reads them, POST saves them (in the kit's store), POST .../reset goes back to the use
// case's preset. Used from the next join on (web and mobile).
import { api, html, on, show } from './kit.js';

// Groups as on the Conference UI Settings page.
const GROUPS = /** @type {[string, string[]][]} */ ([
  ['Audio and video', ['microphone', 'camera', 'fodeviceselection', 'noise-suppression', 'select-background', 'videoquality', 'volume-control', 'closeaudio', 'hideselfview']],
  ['Sharing', ['desktop', 'shareaudio', 'sharedvideo', 'office_share', 'whiteboard', 'livepad']],
  ['Taking part', ['chat', 'raisehand', 'reactions', 'polls', 'closedcaptions', 'voicecommand', 'feedback']],
  ['Hosting', ['participants-pane', 'mute-everyone', 'breakout-rooms', 'recording', 'localrecording', 'livestreaming', 'invite', 'stats', 'adddonorbox', 'addclickNpledge']],
  ['Layout', ['tileview', 'filmstrip', 'horizontalstrip', 'stageview', 'layouts', 'fullscreen', 'zoomin', 'zoomout', 'fit-video', 'pin-user', 'moderator-pin', 'fixed-floating', 'participant-count']],
  ['More', ['settings', 'profile', 'shortcuts', 'help', 'embedmeeting', 'download', 'hangup']],
]);

/**
 * Draw the tab into el.
 * @param {Element} el
 * @param {any} kit  this kit's config (the theme colours for the swatches and the preview)
 */
export function settingsPanel(el, kit) {
  const colors = kit.theme.colors;
  /** @type {any} */
  let conf = null; // { settings, toolbar: [{ value, label }], configOptions, mode }
  /** @type {any} */
  let draft = null; // the settings as changed on this page, not saved yet
  let status = '';
  let problem = '';
  show(el, html`<p class="muted">Loading…</p>`);

  api('/api/kit/host/conference').then((d) => { conf = d; draft = structuredClone(d.settings); render(); })
    .catch((e) => show(el, html`<div class="alert error" role="alert">${e.message}</div>`));

  /** Draw the whole tab from the draft (after loading, saving or resetting); focus: the button to focus again. */
  function render(/** @type {string} */ focus = '') {
    const labels = Object.fromEntries(conf.toolbar.map((/** @type {any} */ t) => [t.value, t.label]));
    const known = new Set(conf.toolbar.map((/** @type {any} */ t) => t.value));
    const placed = new Set(GROUPS.flatMap(([, values]) => values));
    const rest = conf.toolbar.map((/** @type {any} */ t) => t.value).filter((/** @type {string} */ v) => !placed.has(v));
    const grouped = [...GROUPS.map(([name, values]) => [name, values.filter((v) => known.has(v))]), ['Other', rest]].filter(([, v]) => v.length);
    const live = conf.mode === 'live';
    const radio = (/** @type {string} */ value, /** @type {string} */ text, /** @type {boolean} */ disabled) => html`<label class="radio"><input type="radio" name="src" value="${value}" data-source ${draft.configSource === value ? 'checked' : ''} ${disabled ? 'disabled' : ''}>${text}</label>`;

    show(el, html`<div class="layout-2">
      <div class="list">
        <section class="card" aria-labelledby="tb-title">
          <h2 id="tb-title" style="font-size: 20px">Toolbar buttons</h2>
          <p class="muted">The same buttons as Dashboard › Conference UI Settings. Sent as <code>ui_config.TOOLBAR_BUTTONS</code> with every join, on top of your account's saved settings.</p>
          ${grouped.map(([name, values]) => html`<fieldset class="chips-group">
            <legend>${name}</legend>
            <div class="chips">${/** @type {string[]} */ (values).map((v) => html`<label class="chip"><input type="checkbox" data-button="${v}" ${draft.toolbar.includes(v) ? 'checked' : ''}><span>${labels[v] || v}</span></label>`)}</div>
          </fieldset>`)}
        </section>
        <section class="card" aria-labelledby="cfg-title">
          <h2 id="cfg-title" style="font-size: 20px">Joining and video</h2>
          <p class="muted">Dashboard › Config Settings.</p>
          <div class="field" role="radiogroup" aria-label="Which Config Settings meetings use">
            ${radio('kit', ' This kit\'s settings (below)', false)}
            ${radio('account', ` My account's Config Settings${!live ? ' (with your own keys)' : ''}`, !live)}
          </div>
          <fieldset style="border: 0; padding: 0; margin: 0" data-config-fields>${conf.configOptions.map((/** @type {any} */ o) => configField(o))}</fieldset>
          <p class="muted" style="font-size: 14px" data-hd-note>Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.</p>
        </section>
      </div>
      <aside class="list">
        <section class="card" aria-labelledby="look-title">
          <h2 id="look-title" style="font-size: 20px">Colours</h2>
          <label class="switch"><input type="checkbox" data-theme-colors ${draft.themeColors ? 'checked' : ''}> <span>Use this kit's theme colours in the meeting</span></label>
          <div class="swatches" aria-hidden="true">${[colors.primary, colors.dark, colors.accent].map((c) => html`<span style="background: ${c}"></span>`)}</div>
          <p class="muted" style="font-size: 14px">Sets <code>ACCENT1_COLOR</code>, <code>SECONDARY_COLOR</code>, <code>ACCENT2_COLOR</code> and <code>BRAND_WATERMARK_BACKGROUND</code>. Off: your account's Conference UI colours.</p>
        </section>
        <section class="card" aria-labelledby="pv-title">
          <h2 id="pv-title" style="font-size: 20px">Preview</h2>
          <div class="mini-meeting" data-mini><div class="mm-stage"><span></span><span></span></div><div class="mm-bar" data-bar></div></div>
          <p class="muted" style="font-size: 14px; margin-top: 10px" data-counts></p>
        </section>
        <div data-messages></div>
        <div style="display: flex; gap: 10px; flex-wrap: wrap">
          <button class="btn" type="button" data-action="save">Save meeting settings</button>
          <button class="btn ghost" type="button" data-action="reset">Use the use case's settings</button>
        </div>
      </aside>
    </div>`);
    sync();
    if (focus) /** @type {HTMLElement | null} */ (el.querySelector(`[data-action="${focus}"]`))?.focus();
  }

  /** One Config Settings field: a switch (bool), a list (enum) or a number. */
  function configField(/** @type {any} */ o) {
    const id = `c-${o.key}`;
    const value = draft.config[o.key];
    if (o.kind === 'bool') {
      return html`<div class="field setting"><label class="switch"><input type="checkbox" data-config="${o.key}" data-kind="bool" ${value === true ? 'checked' : ''}> <span>${o.label}</span></label></div>`;
    }
    if (o.kind === 'enum') {
      const current = String(value ?? '');
      return html`<div class="field setting"><label for="${id}">${o.label}</label><select id="${id}" class="input" data-config="${o.key}" data-kind="enum">
        <option value="" ${current === '' ? 'selected' : ''}>Not set</option>
        ${(o.values || []).map((/** @type {string} */ v) => html`<option value="${v}" ${current === String(v) ? 'selected' : ''}>${v === '2160' ? 'Ultra HD (2160p)' : v === '1080' ? 'Full HD (1080p)' : `${v}p`}</option>`)}
      </select></div>`;
    }
    return html`<div class="field setting"><label for="${id}">${o.label}</label><input id="${id}" class="input" type="number" data-config="${o.key}" data-kind="int"
      ${o.min != null ? html`min="${o.min}"` : null} ${o.max != null ? html`max="${o.max}"` : null} value="${Number(value ?? 0)}"></div>`;
  }

  /** Update what depends on the draft (preview, the Config Settings switch, the Full HD note, messages) in place. */
  function sync() {
    const labels = Object.fromEntries(conf.toolbar.map((/** @type {any} */ t) => [t.value, t.label]));
    const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (el.querySelector(s));
    /** @type {HTMLFieldSetElement} */ (q('[data-config-fields]')).disabled = draft.configSource !== 'kit';
    q('[data-hd-note]').hidden = !['1080', '2160'].includes(String(draft.config.customResolution ?? ''));
    q('[data-mini]').style.setProperty('--mm', draft.themeColors ? colors.dark : '#111827');
    q('[data-mini]').style.setProperty('--mm-accent', draft.themeColors ? colors.primary : '#4b6790');
    show(q('[data-bar]'), html`${draft.toolbar.slice(0, 14).map((/** @type {string} */ v) => html`<span title="${labels[v] || v}" ${v === 'hangup' ? html`class="end"` : null}>${(labels[v] || v).slice(0, 1)}</span>`)}${draft.toolbar.length > 14 ? html`<span>+${draft.toolbar.length - 14}</span>` : null}`);
    q('[data-counts]').textContent = `${draft.toolbar.length} buttons · meeting options: ${draft.meetingOptions.join(', ') || 'none'}`;
    show(q('[data-messages]'), html`${problem ? html`<div class="alert error" role="alert">${problem}</div>` : null}${status ? html`<div class="alert" role="status">${status}</div>` : null}`);
  }

  // Changes only touch the draft and the preview; Save sends them.
  on(el, 'change', '[data-button]', (box) => {
    const v = box.dataset.button;
    draft.toolbar = draft.toolbar.includes(v) ? draft.toolbar.filter((/** @type {string} */ x) => x !== v) : [...draft.toolbar, v];
    sync();
  });
  on(el, 'change', '[data-source]', (radio) => { draft.configSource = radio.value; sync(); });
  on(el, 'change', '[data-theme-colors]', (box) => { draft.themeColors = box.checked; sync(); });
  const setConfig = (/** @type {any} */ input) => {
    const value = input.dataset.kind === 'bool' ? input.checked : input.dataset.kind === 'int' ? Number(input.value) : input.value;
    draft.config = { ...draft.config, [input.dataset.config]: value };
    sync();
  };
  on(el, 'change', '[data-config]', setConfig);
  on(el, 'input', '[data-config][data-kind="int"]', setConfig);

  on(el, 'click', '[data-action="save"]', async () => {
    problem = '';
    try {
      const r = await api('/api/kit/host/conference', { method: 'POST', body: JSON.stringify({ toolbar: draft.toolbar, config: draft.config, themeColors: draft.themeColors, configSource: draft.configSource }) });
      draft = structuredClone(r.settings);
      status = 'Saved. Meetings joined from now on use these settings.';
      render('save');
    } catch (e) {
      problem = /** @type {Error} */ (e).message;
      sync();
    }
  });
  on(el, 'click', '[data-action="reset"]', async () => {
    problem = '';
    try {
      const r = await api('/api/kit/host/conference/reset', { method: 'POST' });
      draft = structuredClone(r.settings);
      status = 'Back to the use case\'s settings.';
      render('reset');
    } catch (e) {
      problem = /** @type {Error} */ (e).message;
      sync();
    }
  });
}
