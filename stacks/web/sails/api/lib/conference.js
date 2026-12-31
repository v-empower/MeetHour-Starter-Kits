// How this kit's meetings look and behave, in Meet Hour's own terms:
//  - ui: Conference UI Settings (Dashboard › Conference UI Settings): TOOLBAR_BUTTONS, colours, logo, tours ...
//    Sent as ui_config with every join token; Meet Hour merges it on top of the account's saved Conference UI Settings.
//  - config: Config Settings (Dashboard › Config Settings): pre-join page, e-mail field, video quality, start muted ...
//    Sent as config only when the kit uses its own (configSource "kit"): Meet Hour then uses it instead of the
//    account's saved Config Settings for that token. With "account" the account's Config Settings apply.
//  - meetingOptions: Schedule Meeting options (whiteboard, breakout rooms, lobby ...).
// Layers, last wins: use case preset → theme colours → kit.config.json conference (account snapshot, then ui/config)
// → the host dashboard's Meeting settings (saved in the store).
const { appName, catalog, kitConfig, mode, theme, useCase } = require('./kit');
const { load, update } = require('./store');

/**
 * @typedef {{ toolbar: string[], ui: Record<string, string | boolean | string[]>, config: Record<string, string | number | boolean>,
 *   meetingOptions: string[], themeColors: boolean, configSource: 'kit' | 'account' }} ConferenceSettings
 * @typedef {{ toolbar?: string[], config?: Record<string, string | number | boolean>, themeColors?: boolean,
 *   configSource?: 'kit' | 'account' }} HostConferenceChoice
 */

const HEX = /^#[0-9a-f]{6}$/i;

/** The theme colours as Conference UI Settings. @returns {Record<string, string>} */
function themeUi() {
  const c = theme().colors;
  /** @type {Record<string, string>} */
  const out = { THEME_STYLE: 'solid' };
  if (HEX.test(c.primary)) { out.BRAND_WATERMARK_BACKGROUND = c.primary; out.ACCENT1_COLOR = c.primary; }
  if (HEX.test(c.dark)) out.SECONDARY_COLOR = c.dark;
  if (HEX.test(c.accent)) out.ACCENT2_COLOR = c.accent;
  return out;
}

/**
 * The effective settings for the next join.
 * @returns {ConferenceSettings}
 */
function settings() {
  const preset = useCase().conference;
  const kit = kitConfig().conference ?? {};
  const host = /** @type {HostConferenceChoice} */ (load().settings?.conference ?? {});
  const themeColors = host.themeColors ?? kit.themeColors ?? true;
  /** @type {ConferenceSettings['ui']} */
  const ui = { ...preset.ui, APP_NAME: appName().slice(0, 60) };
  if (themeColors) Object.assign(ui, themeUi());
  const logo = theme().logo;
  if (logo && /^https:\/\//.test(logo)) ui.DEFAULT_LOGO_URL = logo;
  Object.assign(ui, kit.account?.ui ?? {}, kit.ui ?? {});
  const toolbar = host.toolbar ?? (Array.isArray(kit.ui?.TOOLBAR_BUTTONS) ? kit.ui.TOOLBAR_BUTTONS : null)
    ?? (Array.isArray(kit.account?.ui?.TOOLBAR_BUTTONS) ? kit.account.ui.TOOLBAR_BUTTONS : null) ?? preset.toolbar;
  delete ui.TOOLBAR_BUTTONS;
  const config = { ...preset.config, ...(kit.account?.config ?? {}), ...(kit.config ?? {}), ...(host.config ?? {}) };
  // Demo meetings always use the kit's Config Settings; live meetings follow the host's choice (default: the kit's when
  // kit.config.json sets any, else the account's saved Config Settings).
  const configSource = mode() === 'demo' ? 'kit' : host.configSource ?? (kit.config || kit.account?.config ? 'kit' : 'account');
  return { toolbar: valid(toolbar), ui, config, meetingOptions: preset.meeting_options, themeColors, configSource };
}

function valid(/** @type {string[]} */ toolbar) {
  const known = new Set(catalog().conference.toolbar.map((t) => t.value));
  return toolbar.filter((v) => known.has(v));
}

/**
 * ui_config for Generate JWT / the demo token. applyMeetingSettings "true": the meeting applies the token's settings
 * (TOOLBAR_BUTTONS among them); native apps read their toolbar only from the token, and only with it.
 */
function uiConfig(s = settings()) {
  return { ...s.ui, applyMeetingSettings: 'true', TOOLBAR_BUTTONS: s.toolbar };
}

/** config for Generate JWT / the demo token, or undefined to keep the account's Config Settings. */
function configFor(s = settings()) {
  return s.configSource === 'kit' && Object.keys(s.config).length ? s.config : undefined;
}

/**
 * Feature flags for the mobile SDKs, from the toolbar and config. Only flags the published SDKs act on: chat,
 * raise-hand and close-captions are left out because the mobile meeting ignores them (its toolbar comes from the
 * token's TOOLBAR_BUTTONS instead).
 * @returns {Record<string, boolean>}
 */
function featureFlags(s = settings()) {
  const has = (/** @type {string} */ v) => s.toolbar.includes(v);
  return {
    'invite.enabled': has('invite'),
    'recording.enabled': has('recording'),
    'live-streaming.enabled': has('livestreaming'),
    'tile-view.enabled': has('tileview'),
    'video-share.enabled': has('sharedvideo'),
    'toolbox.enabled': s.toolbar.length > 0,
    'prejoinpage.enabled': s.config.prejoinPageEnabled !== false,
    'welcomepage.enabled': false,
  };
}

/** What the SDKs and the mobile apps get with a join. */
function forJoin(s = settings()) {
  return { toolbar: s.toolbar, config: s.config, featureFlags: featureFlags(s) };
}

/**
 * The host's Meeting settings: known toolbar buttons and Config Settings only, ints within their range.
 * @param {Record<string, any>} input
 */
function saveHostChoice(input) {
  const known = new Set(catalog().conference.configOptions.map((o) => o.key));
  /** @type {HostConferenceChoice} */
  const clean = {};
  if (Array.isArray(input.toolbar)) clean.toolbar = valid(input.toolbar.map(String));
  if (typeof input.themeColors === 'boolean') clean.themeColors = input.themeColors;
  if (input.configSource === 'kit' || input.configSource === 'account') clean.configSource = input.configSource;
  if (input.config && typeof input.config === 'object') {
    const config = /** @type {Record<string, string | number | boolean>} */ ({});
    for (const o of catalog().conference.configOptions) {
      const v = input.config[o.key];
      if (v === undefined || !known.has(o.key)) continue;
      if (o.kind === 'bool') config[o.key] = v === true || v === 'true';
      else if (o.kind === 'int') config[o.key] = Math.max(o.min ?? 0, Math.min(o.max ?? 100, Number(v) || 0));
      else if (o.kind === 'enum' && o.values?.includes(String(v))) config[o.key] = String(v);
    }
    clean.config = config;
  }
  update((db) => { db.settings = { ...(db.settings ?? {}), conference: clean }; });
  return settings();
}

function resetHostChoice() {
  update((db) => { if (db.settings) delete db.settings.conference; });
  return settings();
}

module.exports = { themeUi, settings, uiConfig, configFor, featureFlags, forJoin, saveHostChoice, resetHostChoice };
