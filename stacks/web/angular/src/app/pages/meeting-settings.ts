// Host dashboard › Meeting settings: this kit's meeting look and behaviour, in Meet Hour's own terms.
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, merged on top of your account's settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is on;
//    otherwise your account's saved Config Settings apply).
// Saved in the kit's store; used from the next join on (web and mobile).
import { Component, afterNextRender, computed, input, signal } from '@angular/core';
import { api } from '../api';

interface Option { key: string; kind: 'bool' | 'int' | 'enum'; label: string; values?: string[]; min?: number; max?: number }
interface Settings { toolbar: string[]; ui: Record<string, unknown>; config: Record<string, unknown>; meetingOptions: string[]; themeColors: boolean; configSource: 'kit' | 'account' }
interface Data { settings: Settings; toolbar: { value: string; label: string }[]; configOptions: Option[]; mode: string }

// Groups as on the Conference UI Settings page.
const GROUPS: [string, string[]][] = [
  ['Audio and video', ['microphone', 'camera', 'fodeviceselection', 'noise-suppression', 'select-background', 'videoquality', 'volume-control', 'closeaudio', 'hideselfview']],
  ['Sharing', ['desktop', 'shareaudio', 'sharedvideo', 'office_share', 'whiteboard', 'livepad']],
  ['Taking part', ['chat', 'raisehand', 'reactions', 'polls', 'closedcaptions', 'voicecommand', 'feedback']],
  ['Hosting', ['participants-pane', 'mute-everyone', 'breakout-rooms', 'recording', 'localrecording', 'livestreaming', 'invite', 'stats', 'adddonorbox', 'addclickNpledge']],
  ['Layout', ['tileview', 'filmstrip', 'horizontalstrip', 'stageview', 'layouts', 'fullscreen', 'zoomin', 'zoomout', 'fit-video', 'pin-user', 'moderator-pin', 'fixed-floating', 'participant-count']],
  ['More', ['settings', 'profile', 'shortcuts', 'help', 'embedmeeting', 'download', 'hangup']],
];

@Component({
  selector: 'kit-meeting-settings',
  host: { style: 'display: contents' },
  template: `
    @if (error() && !draft()) {
      <div class="alert error" role="alert">{{ error() }}</div>
    } @else if (!data() || !draft()) {
      <p class="muted">Loading…</p>
    } @else {
      <div class="layout-2">
        <div class="list">
          <section class="card" aria-labelledby="tb-title">
            <h2 id="tb-title" style="font-size: 20px">Toolbar buttons</h2>
            <p class="muted">The same buttons as Dashboard › Conference UI Settings. Sent as <code>ui_config.TOOLBAR_BUTTONS</code> with every join, on top of your account's saved settings.</p>
            @for (group of grouped(); track group[0]) {
              <fieldset class="chips-group">
                <legend>{{ group[0] }}</legend>
                <div class="chips">
                  @for (v of group[1]; track v) {
                    <label class="chip">
                      <input type="checkbox" [checked]="draft()!.toolbar.includes(v)" (change)="toggle(v)">
                      <span>{{ labels()[v] ?? v }}</span>
                    </label>
                  }
                </div>
              </fieldset>
            }
          </section>

          <section class="card" aria-labelledby="cfg-title">
            <h2 id="cfg-title" style="font-size: 20px">Joining and video</h2>
            <p class="muted">Dashboard › Config Settings.</p>
            <div class="field" role="radiogroup" aria-label="Which Config Settings meetings use">
              <label class="radio"><input type="radio" name="src" [checked]="draft()!.configSource === 'kit'" (change)="patch({ configSource: 'kit' })"> This kit's settings (below)</label>
              <label class="radio"><input type="radio" name="src" [checked]="draft()!.configSource === 'account'" [disabled]="!live()" (change)="patch({ configSource: 'account' })"> My account's Config Settings{{ !live() ? ' (with your own keys)' : '' }}</label>
            </div>
            <fieldset [disabled]="draft()!.configSource !== 'kit'" style="border: 0; padding: 0; margin: 0">
              @for (o of data()!.configOptions; track o.key) {
                <div class="field setting">
                  @if (o.kind === 'bool') {
                    <label class="switch"><input type="checkbox" [checked]="draft()!.config[o.key] === true" (change)="setConfig(o.key, checked($event))"> <span>{{ o.label }}</span></label>
                  } @else if (o.kind === 'enum') {
                    <label [for]="'c-' + o.key">{{ o.label }}</label>
                    <select [id]="'c-' + o.key" class="input" (change)="setConfig(o.key, value($event))">
                      <option value="" [selected]="!draft()!.config[o.key]">Not set</option>
                      @for (v of o.values ?? []; track v) {
                        <option [value]="v" [selected]="'' + draft()!.config[o.key] === v">{{ v === '2160' ? 'Ultra HD (2160p)' : v === '1080' ? 'Full HD (1080p)' : v + 'p' }}</option>
                      }
                    </select>
                  } @else {
                    <label [for]="'c-' + o.key">{{ o.label }}</label>
                    <input [id]="'c-' + o.key" class="input" type="number" [min]="o.min ?? null" [max]="o.max ?? null" [value]="num(draft()!.config[o.key])" (input)="setConfig(o.key, numValue($event))">
                  }
                </div>
              }
            </fieldset>
            @if (hd()) {<p class="muted" style="font-size: 14px">Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.</p>}
          </section>
        </div>

        <aside class="list">
          <section class="card" aria-labelledby="look-title">
            <h2 id="look-title" style="font-size: 20px">Colours</h2>
            <label class="switch"><input type="checkbox" [checked]="draft()!.themeColors" (change)="patch({ themeColors: checked($event) })"> <span>Use this kit's theme colours in the meeting</span></label>
            <div class="swatches" aria-hidden="true">
              @for (c of swatches(); track $index) {<span [style.background]="c"></span>}
            </div>
            <p class="muted" style="font-size: 14px">Sets <code>ACCENT1_COLOR</code>, <code>SECONDARY_COLOR</code>, <code>ACCENT2_COLOR</code> and <code>BRAND_WATERMARK_BACKGROUND</code>. Off: your account's Conference UI colours.</p>
          </section>
          <section class="card" aria-labelledby="pv-title">
            <h2 id="pv-title" style="font-size: 20px">Preview</h2>
            <div class="mini-meeting" [style.--mm]="draft()!.themeColors ? colors().dark : '#111827'" [style.--mm-accent]="draft()!.themeColors ? colors().primary : '#4b6790'">
              <div class="mm-stage"><span></span><span></span></div>
              <div class="mm-bar">@for (v of draft()!.toolbar.slice(0, 14); track v) {<span [attr.title]="labels()[v] ?? v" [class.end]="v === 'hangup'">{{ (labels()[v] ?? v).slice(0, 1) }}</span>}@if (draft()!.toolbar.length > 14) {<span>+{{ draft()!.toolbar.length - 14 }}</span>}</div>
            </div>
            <p class="muted" style="font-size: 14px; margin-top: 10px">{{ draft()!.toolbar.length }} buttons · meeting options: {{ draft()!.meetingOptions.join(', ') || 'none' }}</p>
          </section>
          @if (error()) {<div class="alert error" role="alert">{{ error() }}</div>}
          @if (status()) {<div class="alert" role="status">{{ status() }}</div>}
          <div style="display: flex; gap: 10px; flex-wrap: wrap">
            <button class="btn" (click)="save()">Save meeting settings</button>
            <button class="btn ghost" (click)="reset()">Use the use case's settings</button>
          </div>
        </aside>
      </div>
    }
  `,
})
export class MeetingSettings {
  readonly colors = input.required<{ primary: string; dark: string; accent: string }>();
  protected readonly data = signal<Data | null>(null);
  protected readonly draft = signal<Settings | null>(null);
  protected readonly status = signal('');
  protected readonly error = signal('');

  protected readonly labels = computed(() => Object.fromEntries((this.data()?.toolbar ?? []).map((t) => [t.value, t.label])) as Record<string, string>);
  protected readonly grouped = computed(() => {
    const d = this.data();
    if (!d) return [];
    const known = new Set(d.toolbar.map((t) => t.value));
    const placed = new Set(GROUPS.flatMap(([, v]) => v));
    const rest = d.toolbar.map((t) => t.value).filter((v) => !placed.has(v));
    return [...GROUPS.map(([name, values]) => [name, values.filter((v) => known.has(v))] as [string, string[]]), ['Other', rest] as [string, string[]]].filter(([, v]) => v.length);
  });
  protected readonly live = computed(() => this.data()?.mode === 'live');
  protected readonly hd = computed(() => ['1080', '2160'].includes(String(this.draft()?.config['customResolution'] ?? '')));
  protected readonly swatches = computed(() => [this.colors().primary, this.colors().dark, this.colors().accent]);

  constructor() {
    afterNextRender(() => {
      api<Data>('/api/kit/host/conference').then((d) => { this.data.set(d); this.draft.set(d.settings); }).catch((e) => this.error.set(e.message));
    });
  }

  protected checked(e: Event) { return (e.target as HTMLInputElement).checked; }
  protected value(e: Event) { return (e.target as HTMLSelectElement).value; }
  protected numValue(e: Event) { return Number((e.target as HTMLInputElement).value); }
  protected num(v: unknown) { return Number(v ?? 0); }

  protected patch(p: Partial<Settings>) { this.draft.update((d) => (d ? { ...d, ...p } : d)); }
  protected toggle(v: string) {
    const d = this.draft()!;
    this.patch({ toolbar: d.toolbar.includes(v) ? d.toolbar.filter((x) => x !== v) : [...d.toolbar, v] });
  }
  protected setConfig(k: string, v: unknown) { this.patch({ config: { ...this.draft()!.config, [k]: v } }); }

  protected async save() {
    this.error.set('');
    const d = this.draft()!;
    try {
      const r = await api<{ settings: Settings }>('/api/kit/host/conference', { method: 'POST', body: JSON.stringify({ toolbar: d.toolbar, config: d.config, themeColors: d.themeColors, configSource: d.configSource }) });
      this.draft.set(r.settings);
      this.status.set('Saved. Meetings joined from now on use these settings.');
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  protected async reset() {
    const r = await api<{ settings: Settings }>('/api/kit/host/conference/reset', { method: 'POST' });
    this.draft.set(r.settings);
    this.status.set("Back to the use case's settings.");
  }
}
