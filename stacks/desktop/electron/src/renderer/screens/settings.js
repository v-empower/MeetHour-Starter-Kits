// Settings: the kit server address (empty = kit.config.json "apiUrl", else this computer on "apiPort") with a check
// (GET /api/kit/health), and light / dark (follow macOS, or always light or dark).
import { errorMessage } from '../../shared/api.js';
import { api } from '../bridge.js';
import { refreshServer, reloadSettings, setScheme, state } from '../state.js';
import { alertBox, busy, button, card, field, h, mount, muted, page } from '../dom.js';

// The last check's answer: kept when the screen is drawn again (a new address can change what the kit server says).
let lastResult = null;

export function settingsScreen(view) {
  const result = h('div', { 'aria-live': 'polite' });
  const show = (text, tone) => {
    lastResult = [text, tone];
    mount(result, alertBox(text, tone, 'server-check'));
  };
  if (lastResult) show(...lastResult);
  const address = field('Kit server address', {
    kind: 'url', value: state.settings.serverAddress, placeholder: state.settings.defaultApiBase, testId: 'server-address', onEnter: () => save.click(),
  });
  const now = h('p', { class: 'muted small', 'data-testid': 'server-now' });
  const drawNow = () => { now.textContent = `Now: ${state.settings.apiBase}. Empty: ${state.settings.defaultApiBase} (kit.config.json).`; };
  drawNow();

  async function check() {
    try {
      const r = await api.health();
      show(`The kit server answers: ${r.mode} mode, theme ${r.theme}, use case ${r.useCase} (kit API ${r.version}).`, null);
    } catch (e) {
      show(errorMessage(e), 'error');
    }
  }

  const save = button('Save and check', () => busy(save, async () => {
    mount(result);
    lastResult = null;
    try {
      state.settings = await api.settings.setServer(address.input.value);
      address.input.value = state.settings.serverAddress;
      drawNow();
      await check();
      await refreshServer();
    } catch (e) {
      show(errorMessage(e), 'error');
    }
  }), { testId: 'settings-save' });

  const reset = button('Use kit.config.json', () => { address.input.value = ''; save.click(); }, { variant: 'ghost' });

  const schemes = [['system', 'Follow macOS'], ['light', 'Light'], ['dark', 'Dark']];
  const appearance = h('fieldset', { class: 'chips-group' }, h('legend', null, 'Appearance'),
    h('div', { class: 'chips' }, schemes.map(([value, label]) => h('label', { class: 'chip' },
      h('input', { type: 'radio', name: 'scheme', value, checked: state.scheme === value, 'data-testid': `scheme-${value}`, onchange: () => setScheme(value) }), label))));

  mount(view, page('Settings',
    h('div', { class: 'layout-2' },
      card({ 'data-testid': 'settings-server' },
        h('h2', null, 'Kit server'),
        muted("The app talks to the kit's web app (its kit API). On this computer that is localhost on the web app's port; for a kit server elsewhere, enter its address (http://<computer IP>:<port>) or your deployed kit's URL."),
        address.el, now,
        h('div', { class: 'actions' }, save, state.settings.serverAddress ? reset : null),
        result),
      card(null, appearance, muted('The meeting follows its own Meet Hour look; the kit screens follow this choice.')))));
  reloadSettings().then(drawNow, () => undefined);
}
