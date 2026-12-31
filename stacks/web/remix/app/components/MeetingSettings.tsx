// Host dashboard › Meeting settings: this kit's meeting look and behaviour, in Meet Hour's own terms.
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, merged on top of your account's settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is on;
//    otherwise your account's saved Config Settings apply).
// Saved in the kit's store (POST /api/kit/host/conference); used from the next join on (web and mobile).
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/client';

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

export default function MeetingSettings({ colors }: { colors: { primary: string; dark: string; accent: string } }) {
  const [data, setData] = useState<Data | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<Data>('/api/kit/host/conference').then((d) => { setData(d); setDraft(d.settings); }).catch((e) => setError(e.message));
  }, []);

  const labels = useMemo(() => Object.fromEntries((data?.toolbar ?? []).map((t) => [t.value, t.label])), [data]);
  const grouped = useMemo(() => {
    if (!data) return [];
    const known = new Set(data.toolbar.map((t) => t.value));
    const placed = new Set(GROUPS.flatMap(([, v]) => v));
    const rest = data.toolbar.map((t) => t.value).filter((v) => !placed.has(v));
    return [...GROUPS.map(([name, values]) => [name, values.filter((v) => known.has(v))] as [string, string[]]), ['Other', rest] as [string, string[]]].filter(([, v]) => v.length);
  }, [data]);

  if (error && !draft) return <div className="alert error" role="alert">{error}</div>;
  if (!data || !draft) return <p className="muted">Loading…</p>;

  const toggle = (v: string) => setDraft({ ...draft, toolbar: draft.toolbar.includes(v) ? draft.toolbar.filter((x) => x !== v) : [...draft.toolbar, v] });
  const setConfig = (k: string, v: unknown) => setDraft({ ...draft, config: { ...draft.config, [k]: v } });
  const save = async () => {
    setError('');
    try {
      const r = await api<{ settings: Settings }>('/api/kit/host/conference', { method: 'POST', body: JSON.stringify({ toolbar: draft.toolbar, config: draft.config, themeColors: draft.themeColors, configSource: draft.configSource }) });
      setDraft(r.settings);
      setStatus('Saved. Meetings joined from now on use these settings.');
    } catch (e) { setError((e as Error).message); }
  };
  const reset = async () => {
    setError('');
    try {
      const r = await api<{ settings: Settings }>('/api/kit/host/conference/reset', { method: 'POST' });
      setDraft(r.settings);
      setStatus('Back to the use case\'s settings.');
    } catch (e) { setError((e as Error).message); }
  };
  const live = data.mode === 'live';

  return (
    <div className="layout-2">
      <div className="list">
        <section className="card" aria-labelledby="tb-title">
          <h2 id="tb-title" style={{ fontSize: 20 }}>Toolbar buttons</h2>
          <p className="muted">The same buttons as Dashboard › Conference UI Settings. Sent as <code>ui_config.TOOLBAR_BUTTONS</code> with every join, on top of your account&apos;s saved settings.</p>
          {grouped.map(([name, values]) => (
            <fieldset key={name} className="chips-group">
              <legend>{name}</legend>
              <div className="chips">
                {values.map((v) => (
                  <label key={v} className="chip">
                    <input type="checkbox" checked={draft.toolbar.includes(v)} onChange={() => toggle(v)} />
                    <span>{labels[v] ?? v}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </section>

        <section className="card" aria-labelledby="cfg-title">
          <h2 id="cfg-title" style={{ fontSize: 20 }}>Joining and video</h2>
          <p className="muted">Dashboard › Config Settings.</p>
          <div className="field" role="radiogroup" aria-label="Which Config Settings meetings use">
            <label className="radio"><input type="radio" name="src" checked={draft.configSource === 'kit'} onChange={() => setDraft({ ...draft, configSource: 'kit' })} /> This kit&apos;s settings (below)</label>
            <label className="radio"><input type="radio" name="src" checked={draft.configSource === 'account'} disabled={!live} onChange={() => setDraft({ ...draft, configSource: 'account' })} /> My account&apos;s Config Settings{!live ? ' (with your own keys)' : ''}</label>
          </div>
          <fieldset disabled={draft.configSource !== 'kit'} style={{ border: 0, padding: 0, margin: 0 }}>
            {data.configOptions.map((o) => (
              <div className="field setting" key={o.key}>
                {o.kind === 'bool' ? (
                  <label className="switch"><input type="checkbox" checked={draft.config[o.key] === true} onChange={(e) => setConfig(o.key, e.target.checked)} /> <span>{o.label}</span></label>
                ) : o.kind === 'enum' ? (
                  <><label htmlFor={`c-${o.key}`}>{o.label}</label>
                    <select id={`c-${o.key}`} className="input" value={String(draft.config[o.key] ?? '')} onChange={(e) => setConfig(o.key, e.target.value)}>
                      <option value="">Not set</option>
                      {o.values!.map((v) => <option key={v} value={v}>{v === '2160' ? 'Ultra HD (2160p)' : v === '1080' ? 'Full HD (1080p)' : `${v}p`}</option>)}
                    </select></>
                ) : (
                  <><label htmlFor={`c-${o.key}`}>{o.label}</label>
                    <input id={`c-${o.key}`} className="input" type="number" min={o.min} max={o.max} value={Number(draft.config[o.key] ?? 0)} onChange={(e) => setConfig(o.key, Number(e.target.value))} /></>
                )}
              </div>
            ))}
          </fieldset>
          {['1080', '2160'].includes(String(draft.config.customResolution ?? '')) ? <p className="muted" style={{ fontSize: 14 }}>Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.</p> : null}
        </section>
      </div>

      <aside className="list">
        <section className="card" aria-labelledby="look-title">
          <h2 id="look-title" style={{ fontSize: 20 }}>Colours</h2>
          <label className="switch"><input type="checkbox" checked={draft.themeColors} onChange={(e) => setDraft({ ...draft, themeColors: e.target.checked })} /> <span>Use this kit&apos;s theme colours in the meeting</span></label>
          <div className="swatches" aria-hidden="true">
            {[colors.primary, colors.dark, colors.accent].map((c) => <span key={c} style={{ background: c }} />)}
          </div>
          <p className="muted" style={{ fontSize: 14 }}>Sets <code>ACCENT1_COLOR</code>, <code>SECONDARY_COLOR</code>, <code>ACCENT2_COLOR</code> and <code>BRAND_WATERMARK_BACKGROUND</code>. Off: your account&apos;s Conference UI colours.</p>
        </section>
        <section className="card" aria-labelledby="pv-title">
          <h2 id="pv-title" style={{ fontSize: 20 }}>Preview</h2>
          <div className="mini-meeting" style={{ ['--mm' as string]: draft.themeColors ? colors.dark : '#111827', ['--mm-accent' as string]: draft.themeColors ? colors.primary : '#4b6790' }}>
            <div className="mm-stage"><span /><span /></div>
            <div className="mm-bar">{draft.toolbar.slice(0, 14).map((v) => <span key={v} title={labels[v] ?? v} className={v === 'hangup' ? 'end' : ''}>{(labels[v] ?? v).slice(0, 1)}</span>)}{draft.toolbar.length > 14 ? <span>+{draft.toolbar.length - 14}</span> : null}</div>
          </div>
          <p className="muted" style={{ fontSize: 14, marginTop: 10 }}>{draft.toolbar.length} buttons · meeting options: {draft.meetingOptions.join(', ') || 'none'}</p>
        </section>
        <div data-messages="">
          {error ? <div className="alert error" role="alert">{error}</div> : null}
          {status ? <div className="alert" role="status">{status}</div> : null}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn" type="button" data-action="save" onClick={save}>Save meeting settings</button>
          <button className="btn ghost" type="button" data-action="reset" onClick={reset}>Use the use case&apos;s settings</button>
        </div>
      </aside>
    </div>
  );
}
