<script setup lang="ts">
// Host dashboard › Meeting settings: this kit's meeting look and behaviour, in Meet Hour's own terms.
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, merged on top of your account's settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is on;
//    otherwise your account's saved Config Settings apply).
// Saved in the kit's store; used from the next join on (web and mobile).
import { computed, onMounted, ref } from 'vue';
import { api, useKit } from '../kit';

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

const colors = useKit().theme.colors;
const data = ref<Data | null>(null);
const draft = ref<Settings | null>(null);
const status = ref('');
const error = ref('');

onMounted(() => {
  api<Data>('/api/kit/host/conference').then((d) => { data.value = d; draft.value = d.settings; }).catch((e) => { error.value = e.message; });
});

const labels = computed<Record<string, string>>(() => Object.fromEntries((data.value?.toolbar ?? []).map((t) => [t.value, t.label])));
const grouped = computed(() => {
  if (!data.value) return [];
  const known = new Set(data.value.toolbar.map((t) => t.value));
  const placed = new Set(GROUPS.flatMap(([, v]) => v));
  const rest = data.value.toolbar.map((t) => t.value).filter((v) => !placed.has(v));
  return [...GROUPS.map(([name, values]) => [name, values.filter((v) => known.has(v))] as [string, string[]]), ['Other', rest] as [string, string[]]].filter(([, v]) => v.length);
});
const live = computed(() => data.value?.mode === 'live');

function toggle(v: string) {
  const d = draft.value!;
  draft.value = { ...d, toolbar: d.toolbar.includes(v) ? d.toolbar.filter((x) => x !== v) : [...d.toolbar, v] };
}
function setConfig(k: string, v: unknown) {
  draft.value = { ...draft.value!, config: { ...draft.value!.config, [k]: v } };
}
function set<K extends keyof Settings>(k: K, v: Settings[K]) {
  draft.value = { ...draft.value!, [k]: v };
}
const optionLabel = (v: string) => (v === '2160' ? 'Ultra HD (2160p)' : v === '1080' ? 'Full HD (1080p)' : `${v}p`);

async function save() {
  error.value = '';
  const d = draft.value!;
  try {
    const r = await api<{ settings: Settings }>('/api/kit/host/conference', { method: 'POST', body: JSON.stringify({ toolbar: d.toolbar, config: d.config, themeColors: d.themeColors, configSource: d.configSource }) });
    draft.value = r.settings;
    status.value = 'Saved. Meetings joined from now on use these settings.';
  } catch (e) { error.value = (e as Error).message; }
}
async function reset() {
  error.value = '';
  try {
    const r = await api<{ settings: Settings }>('/api/kit/host/conference/reset', { method: 'POST' });
    draft.value = r.settings;
    status.value = 'Back to the use case\'s settings.';
  } catch (e) { error.value = (e as Error).message; }
}
</script>

<template>
  <div v-if="error && !draft" class="alert error" role="alert">{{ error }}</div>
  <p v-else-if="!data || !draft" class="muted">Loading…</p>
  <div v-else class="layout-2">
    <div class="list">
      <section class="card" aria-labelledby="tb-title">
        <h2 id="tb-title" style="font-size: 20px">Toolbar buttons</h2>
        <p class="muted">The same buttons as Dashboard › Conference UI Settings. Sent as <code>ui_config.TOOLBAR_BUTTONS</code> with every join, on top of your account's saved settings.</p>
        <fieldset v-for="[name, values] in grouped" :key="name" class="chips-group">
          <legend>{{ name }}</legend>
          <div class="chips">
            <label v-for="v in values" :key="v" class="chip">
              <input type="checkbox" :checked="draft.toolbar.includes(v)" @change="toggle(v)">
              <span>{{ labels[v] ?? v }}</span>
            </label>
          </div>
        </fieldset>
      </section>

      <section class="card" aria-labelledby="cfg-title">
        <h2 id="cfg-title" style="font-size: 20px">Joining and video</h2>
        <p class="muted">Dashboard › Config Settings.</p>
        <div class="field" role="radiogroup" aria-label="Which Config Settings meetings use">
          <label class="radio"><input type="radio" name="src" :checked="draft.configSource === 'kit'" @change="set('configSource', 'kit')"> This kit's settings (below)</label>
          <label class="radio"><input type="radio" name="src" :checked="draft.configSource === 'account'" :disabled="!live" @change="set('configSource', 'account')"> My account's Config Settings{{ !live ? ' (with your own keys)' : '' }}</label>
        </div>
        <fieldset :disabled="draft.configSource !== 'kit'" style="border: 0; padding: 0; margin: 0">
          <div v-for="o in data.configOptions" :key="o.key" class="field setting">
            <label v-if="o.kind === 'bool'" class="switch"><input type="checkbox" :checked="draft.config[o.key] === true" @change="setConfig(o.key, ($event.target as HTMLInputElement).checked)"> <span>{{ o.label }}</span></label>
            <template v-else-if="o.kind === 'enum'">
              <label :for="`c-${o.key}`">{{ o.label }}</label>
              <select :id="`c-${o.key}`" class="input" :value="String(draft.config[o.key] ?? '')" @change="setConfig(o.key, ($event.target as HTMLSelectElement).value)">
                <option value="">Not set</option>
                <option v-for="v in o.values" :key="v" :value="v">{{ optionLabel(v) }}</option>
              </select>
            </template>
            <template v-else>
              <label :for="`c-${o.key}`">{{ o.label }}</label>
              <input :id="`c-${o.key}`" class="input" type="number" :min="o.min" :max="o.max" :value="Number(draft.config[o.key] ?? 0)" @input="setConfig(o.key, Number(($event.target as HTMLInputElement).value))">
            </template>
          </div>
        </fieldset>
        <p v-if="['1080', '2160'].includes(String(draft.config.customResolution ?? ''))" class="muted" style="font-size: 14px">Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.</p>
      </section>
    </div>

    <aside class="list">
      <section class="card" aria-labelledby="look-title">
        <h2 id="look-title" style="font-size: 20px">Colours</h2>
        <label class="switch"><input type="checkbox" :checked="draft.themeColors" @change="set('themeColors', ($event.target as HTMLInputElement).checked)"> <span>Use this kit's theme colours in the meeting</span></label>
        <div class="swatches" aria-hidden="true">
          <span v-for="c in [colors.primary, colors.dark, colors.accent]" :key="c" :style="{ background: c }" />
        </div>
        <p class="muted" style="font-size: 14px">Sets <code>ACCENT1_COLOR</code>, <code>SECONDARY_COLOR</code>, <code>ACCENT2_COLOR</code> and <code>BRAND_WATERMARK_BACKGROUND</code>. Off: your account's Conference UI colours.</p>
      </section>
      <section class="card" aria-labelledby="pv-title">
        <h2 id="pv-title" style="font-size: 20px">Preview</h2>
        <div class="mini-meeting" :style="{ '--mm': draft.themeColors ? colors.dark : '#111827', '--mm-accent': draft.themeColors ? colors.primary : '#4b6790' }">
          <div class="mm-stage"><span /><span /></div>
          <div class="mm-bar"><span v-for="v in draft.toolbar.slice(0, 14)" :key="v" :title="labels[v] ?? v" :class="v === 'hangup' ? 'end' : undefined">{{ (labels[v] ?? v).slice(0, 1) }}</span><span v-if="draft.toolbar.length > 14">+{{ draft.toolbar.length - 14 }}</span></div>
        </div>
        <p class="muted" style="font-size: 14px; margin-top: 10px">{{ draft.toolbar.length }} buttons · meeting options: {{ draft.meetingOptions.join(', ') || 'none' }}</p>
      </section>
      <div v-if="error" class="alert error" role="alert">{{ error }}</div>
      <div v-if="status" class="alert" role="status">{{ status }}</div>
      <div style="display: flex; gap: 10px; flex-wrap: wrap">
        <button class="btn" type="button" @click="save">Save meeting settings</button>
        <button class="btn ghost" type="button" @click="reset">Use the use case's settings</button>
      </div>
    </aside>
  </div>
</template>
