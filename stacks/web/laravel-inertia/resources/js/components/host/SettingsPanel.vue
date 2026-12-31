<script setup>
// Meeting settings: this kit's meeting look and behaviour, in Meet Hour's own terms:
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, merged on top of your account's settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is
//    on; otherwise your account's saved Config Settings apply).
// Saved in the kit's database; used from the next join on (web and mobile).
import { computed, inject, nextTick, onMounted, ref } from 'vue';
import { api } from '../../lib/kit.js';

const { p } = inject('host');

// Groups as on the Conference UI Settings page; buttons not listed here go under "Other".
const GROUPS = [
  ['Audio and video', ['microphone', 'camera', 'fodeviceselection', 'noise-suppression', 'select-background', 'videoquality', 'volume-control', 'closeaudio', 'hideselfview']],
  ['Sharing', ['desktop', 'shareaudio', 'sharedvideo', 'office_share', 'whiteboard', 'livepad']],
  ['Taking part', ['chat', 'raisehand', 'reactions', 'polls', 'closedcaptions', 'voicecommand', 'feedback']],
  ['Hosting', ['participants-pane', 'mute-everyone', 'breakout-rooms', 'recording', 'localrecording', 'livestreaming', 'invite', 'stats', 'adddonorbox', 'addclickNpledge']],
  ['Layout', ['tileview', 'filmstrip', 'horizontalstrip', 'stageview', 'layouts', 'fullscreen', 'zoomin', 'zoomout', 'fit-video', 'pin-user', 'moderator-pin', 'fixed-floating', 'participant-count']],
  ['More', ['settings', 'profile', 'shortcuts', 'help', 'embedmeeting', 'download', 'hangup']],
];

const conf = ref(null);
const draft = ref(null);
const loadError = ref('');
const status = ref('');
const problem = ref('');
const saveButton = ref(null);
const resetButton = ref(null);
const clone = (s) => JSON.parse(JSON.stringify(s));

onMounted(async () => {
  try {
    conf.value = await api('/api/kit/host/conference');
    draft.value = clone(conf.value.settings);
  } catch (e) {
    loadError.value = e.message;
  }
});

const labels = computed(() => Object.fromEntries(conf.value.toolbar.map((t) => [t.value, t.label])));
const grouped = computed(() => {
  const known = new Set(conf.value.toolbar.map((t) => t.value));
  const placed = new Set(GROUPS.flatMap(([, v]) => v));
  const rest = conf.value.toolbar.map((t) => t.value).filter((v) => !placed.has(v));
  return [...GROUPS.map(([name, values]) => [name, values.filter((v) => known.has(v))]), ['Other', rest]].filter(([, v]) => v.length);
});
const live = computed(() => conf.value.mode === 'live');
const fullHd = computed(() => ['1080', '2160'].includes(String(draft.value.config.customResolution ?? '')));
const previewStyle = computed(() => ({ '--mm': draft.value.themeColors ? p.colors.dark : '#111827', '--mm-accent': draft.value.themeColors ? p.colors.primary : '#4b6790' }));
const resolution = (v) => (v === '2160' ? 'Ultra HD (2160p)' : v === '1080' ? 'Full HD (1080p)' : `${v}p`);

function toggle(v) {
  draft.value.toolbar = draft.value.toolbar.includes(v) ? draft.value.toolbar.filter((x) => x !== v) : [...draft.value.toolbar, v];
}

function setConfig(key, value) {
  draft.value.config = { ...draft.value.config, [key]: value };
}

async function send(path, body, done, button) {
  problem.value = '';
  try {
    const r = await api(path, { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) });
    draft.value = clone(r.settings);
    status.value = done;
    await nextTick();
    button.value?.focus();
  } catch (e) {
    problem.value = e.message;
  }
}

const save = () => send('/api/kit/host/conference', { toolbar: draft.value.toolbar, config: draft.value.config, themeColors: draft.value.themeColors, configSource: draft.value.configSource },
  'Saved. Meetings joined from now on use these settings.', saveButton);
const reset = () => send('/api/kit/host/conference/reset', null, 'Back to the use case\'s settings.', resetButton);
</script>

<template>
  <div v-if="loadError"><div class="alert error" role="alert">{{ loadError }}</div></div>
  <div v-else-if="!draft"><p class="muted">Loading…</p></div>
  <div v-else>
    <div class="layout-2">
      <div class="list">
        <section class="card" aria-labelledby="tb-title">
          <h2 id="tb-title" style="font-size: 20px">Toolbar buttons</h2>
          <p class="muted">The same buttons as Dashboard › Conference UI Settings. Sent as <code>ui_config.TOOLBAR_BUTTONS</code> with every join, on top of your account's saved settings.</p>
          <fieldset v-for="[name, values] in grouped" :key="name" class="chips-group">
            <legend>{{ name }}</legend>
            <div class="chips">
              <label v-for="v in values" :key="v" class="chip"><input type="checkbox" :checked="draft.toolbar.includes(v)" @change="toggle(v)"><span>{{ labels[v] || v }}</span></label>
            </div>
          </fieldset>
        </section>
        <section class="card" aria-labelledby="cfg-title">
          <h2 id="cfg-title" style="font-size: 20px">Joining and video</h2>
          <p class="muted">Dashboard › Config Settings.</p>
          <div class="field" role="radiogroup" aria-label="Which Config Settings meetings use">
            <label class="radio"><input type="radio" name="src" :checked="draft.configSource === 'kit'" @change="draft.configSource = 'kit'"> This kit's settings (below)</label>
            <label class="radio"><input type="radio" name="src" :checked="draft.configSource === 'account'" :disabled="!live" @change="draft.configSource = 'account'"> My account's Config Settings{{ live ? '' : ' (with your own keys)' }}</label>
          </div>
          <fieldset :disabled="draft.configSource !== 'kit'" style="border: 0; padding: 0; margin: 0">
            <div v-for="o in conf.configOptions" :key="o.key" class="field setting">
              <label v-if="o.kind === 'bool'" class="switch"><input type="checkbox" :checked="draft.config[o.key] === true" @change="setConfig(o.key, $event.target.checked)"> <span>{{ o.label }}</span></label>
              <template v-else-if="o.kind === 'enum'">
                <label :for="`c-${o.key}`">{{ o.label }}</label>
                <select :id="`c-${o.key}`" class="input" :value="String(draft.config[o.key] ?? '')" @change="setConfig(o.key, $event.target.value)">
                  <option value="">Not set</option>
                  <option v-for="v in o.values || []" :key="v" :value="v">{{ resolution(v) }}</option>
                </select>
              </template>
              <template v-else>
                <label :for="`c-${o.key}`">{{ o.label }}</label>
                <input :id="`c-${o.key}`" class="input" type="number" :min="o.min ?? null" :max="o.max ?? null" :value="Number(draft.config[o.key] ?? 0)" @input="setConfig(o.key, Number($event.target.value))">
              </template>
            </div>
          </fieldset>
          <p v-show="fullHd" class="muted" style="font-size: 14px">Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.</p>
        </section>
      </div>
      <aside class="list">
        <section class="card" aria-labelledby="look-title">
          <h2 id="look-title" style="font-size: 20px">Colours</h2>
          <label class="switch"><input type="checkbox" :checked="draft.themeColors" @change="draft.themeColors = $event.target.checked"> <span>Use this kit's theme colours in the meeting</span></label>
          <div class="swatches" aria-hidden="true"><span v-for="(c, i) in [p.colors.primary, p.colors.dark, p.colors.accent]" :key="i" :style="{ background: c }"></span></div>
          <p class="muted" style="font-size: 14px">Sets <code>ACCENT1_COLOR</code>, <code>SECONDARY_COLOR</code>, <code>ACCENT2_COLOR</code> and <code>BRAND_WATERMARK_BACKGROUND</code>. Off: your account's Conference UI colours.</p>
        </section>
        <section class="card" aria-labelledby="pv-title">
          <h2 id="pv-title" style="font-size: 20px">Preview</h2>
          <div class="mini-meeting" :style="previewStyle">
            <div class="mm-stage"><span></span><span></span></div>
            <div class="mm-bar">
              <span v-for="v in draft.toolbar.slice(0, 14)" :key="v" :title="labels[v] || v" :class="v === 'hangup' ? 'end' : null">{{ (labels[v] || v).slice(0, 1) }}</span>
              <span v-if="draft.toolbar.length > 14">+{{ draft.toolbar.length - 14 }}</span>
            </div>
          </div>
          <p class="muted" style="font-size: 14px; margin-top: 10px">{{ draft.toolbar.length }} buttons · meeting options: {{ draft.meetingOptions.join(', ') || 'none' }}</p>
        </section>
        <div data-messages>
          <div v-if="problem" class="alert error" role="alert">{{ problem }}</div>
          <div v-if="status" class="alert" role="status">{{ status }}</div>
        </div>
        <div style="display: flex; gap: 10px; flex-wrap: wrap">
          <button ref="saveButton" class="btn" type="button" data-action="save" @click="save">Save meeting settings</button>
          <button ref="resetButton" class="btn ghost" type="button" data-action="reset" @click="reset">Use the use case's settings</button>
        </div>
      </aside>
    </div>
  </div>
</template>
