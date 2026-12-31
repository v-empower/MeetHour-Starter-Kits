// How this kit's meetings look and behave, in Meet Hour's own terms:
//  - ui: Conference UI Settings (Dashboard › Conference UI Settings): TOOLBAR_BUTTONS, colours, logo, tours ...
//    Sent as ui_config with every join token (always with applyMeetingSettings "true"); Meet Hour merges it on top of
//    the account's saved Conference UI Settings.
//  - config: Config Settings (Dashboard › Config Settings): pre-join page, e-mail field, video quality, start muted ...
//    Sent as config only when the kit uses its own (configSource "kit"; always in demo mode).
//  - meetingOptions: Schedule Meeting options (whiteboard, breakout rooms, lobby ...).
// Layers, last wins: use case preset → theme colours → kit.config.json conference (account snapshot, then ui/config)
// → the host dashboard's Meeting settings (kept in the store).
import { Injectable } from '@nestjs/common';
import { KitConfigService } from './kit-config.service';
import { StoreService } from './store.service';
import type { HostConferenceChoice } from './types';

export interface ConferenceSettings {
  toolbar: string[];
  ui: Record<string, unknown>;
  config: Record<string, string | number | boolean>;
  meetingOptions: string[];
  themeColors: boolean;
  configSource: 'kit' | 'account';
}

/** The silent observer's read-only buttons (Meet Hour GHOST_MODE_BUTTONS). */
export const GHOST_TOOLBAR = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];

const HEX = /^#[0-9a-f]{6}$/i;
const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const list = (v: unknown): string[] | null => (Array.isArray(v) ? v.map(String) : null);

@Injectable()
export class ConferenceService {
  constructor(private readonly kit: KitConfigService, private readonly store: StoreService) {}

  /** The theme's colours as Conference UI Settings. */
  themeUi(): Record<string, string> {
    const c = this.kit.theme().colors;
    const out: Record<string, string> = { THEME_STYLE: 'solid' };
    if (HEX.test(c.primary)) { out.BRAND_WATERMARK_BACKGROUND = c.primary; out.ACCENT1_COLOR = c.primary; }
    if (HEX.test(c.dark)) out.SECONDARY_COLOR = c.dark;
    if (HEX.test(c.accent)) out.ACCENT2_COLOR = c.accent;
    return out;
  }

  /** The effective settings for the next join. */
  settings(): ConferenceSettings {
    const preset = this.kit.useCase().conference;
    const kit = obj(this.kit.file().conference);
    const account = obj(kit.account);
    const host: HostConferenceChoice = this.store.load().settings?.conference ?? {};
    const themeColors = host.themeColors ?? (typeof kit.themeColors === 'boolean' ? kit.themeColors : true);
    const ui: Record<string, unknown> = { ...preset.ui, APP_NAME: this.kit.appName().slice(0, 60) };
    if (themeColors) Object.assign(ui, this.themeUi());
    const logo = this.kit.theme().logo;
    if (logo && /^https:\/\//.test(logo)) ui.DEFAULT_LOGO_URL = logo;
    Object.assign(ui, obj(account.ui), obj(kit.ui));
    const toolbar = host.toolbar ?? list(obj(kit.ui).TOOLBAR_BUTTONS) ?? list(obj(account.ui).TOOLBAR_BUTTONS) ?? preset.toolbar;
    delete ui.TOOLBAR_BUTTONS;
    const config = { ...preset.config, ...obj(account.config), ...obj(kit.config), ...(host.config ?? {}) };
    // Demo meetings always use the kit's Config Settings; live meetings follow the host's choice (default: the kit's
    // when kit.config.json sets any, else the account's saved Config Settings).
    const configSource = this.kit.mode() === 'demo' ? 'kit' : host.configSource ?? (kit.config || account.config ? 'kit' : 'account');
    return { toolbar: this.valid(toolbar), ui, config, meetingOptions: [...(preset.meeting_options ?? [])], themeColors, configSource };
  }

  /** The settings for the silent observer: the ghost toolbar (sent as ui_config.TOOLBAR_BUTTONS too). */
  forObserver(s = this.settings()): ConferenceSettings {
    return { ...s, toolbar: [...GHOST_TOOLBAR] };
  }

  private valid(toolbar: string[]): string[] {
    const known = new Set(this.kit.catalog().conference.toolbar.map((t) => t.value));
    return toolbar.filter((v) => known.has(v));
  }

  /**
   * ui_config for Generate JWT and the demo token. applyMeetingSettings "true": the meeting applies the token's
   * settings (TOOLBAR_BUTTONS among them); the mobile apps take their toolbar only from the token, and only with it.
   */
  uiConfig(s = this.settings()): Record<string, unknown> {
    return { ...s.ui, applyMeetingSettings: 'true', TOOLBAR_BUTTONS: s.toolbar };
  }

  /** config for Generate JWT / the demo token, or undefined to keep the account's Config Settings. */
  configFor(s = this.settings()): Record<string, unknown> | undefined {
    return s.configSource === 'kit' && Object.keys(s.config).length ? s.config : undefined;
  }

  /**
   * Feature flags for the mobile SDKs, from the toolbar and config. Only flags the published SDKs act on: chat,
   * raise-hand and close-captions are left out because the mobile meeting ignores them.
   */
  featureFlags(s = this.settings()): Record<string, boolean> {
    const has = (v: string) => s.toolbar.includes(v);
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

  /** What the web embed and the mobile apps get with a join: { toolbar, config, featureFlags }. */
  forJoin(s = this.settings()) {
    return { toolbar: s.toolbar, config: s.config as Record<string, unknown>, featureFlags: this.featureFlags(s) };
  }

  /** Save the host's Meeting settings; unknown buttons, options and values are dropped. */
  saveHostChoice(input: Record<string, unknown>): ConferenceSettings {
    const clean: HostConferenceChoice = {};
    const toolbar = list(input.toolbar);
    if (toolbar) clean.toolbar = this.valid(toolbar);
    if (typeof input.themeColors === 'boolean') clean.themeColors = input.themeColors;
    if (input.configSource === 'kit' || input.configSource === 'account') clean.configSource = input.configSource;
    const config = obj(input.config);
    if (input.config !== undefined) {
      clean.config = {};
      for (const o of this.kit.catalog().conference.configOptions) {
        const v = config[o.key];
        if (v === undefined || v === null) continue;
        if (o.kind === 'bool') clean.config[o.key] = v === true || v === 'true';
        else if (o.kind === 'int') clean.config[o.key] = Math.max(o.min ?? 0, Math.min(o.max ?? 100, Math.round(Number(v)) || 0));
        else if (o.kind === 'enum' && o.values?.includes(String(v))) clean.config[o.key] = String(v);
      }
    }
    this.store.update((db) => { db.settings = { ...db.settings, conference: clean }; });
    return this.settings();
  }

  /** Back to the use case preset. */
  resetHostChoice(): ConferenceSettings {
    this.store.update((db) => { delete db.settings.conference; });
    return this.settings();
  }
}
