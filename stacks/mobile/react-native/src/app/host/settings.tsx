// Host dashboard › Meeting settings: this kit's meeting look and behaviour, in Meet Hour's own terms (the same as the
// web dashboard's tab). Saved on the kit server (GET / POST /api/kit/host/conference) and used from the next join on,
// on the web and in this app.
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, on top of the account's saved settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is on).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from '../../nav';
import { useKit } from '../../kit-context';
import { isHostAuth, type ConferenceAnswer, type ConferenceSettings } from '../../api';
import { groupToolbar, resolutionLabel } from '../../conference';
import { LoadProblem } from '../../components/problems';
import { Stepper } from '../../components/Stepper';
import { Alert, Button, Card, Chip, H2, H3, Icon, Loading, Muted, Screen, SwitchRow } from '../../components/ui';

export default function MeetingSettings() {
  const { api, hostCode, signOut, theme, t } = useKit();
  const [data, setData] = useState<ConferenceAnswer | null>(null);
  const [draft, setDraft] = useState<ConferenceSettings | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState<'save' | 'reset' | null>(null);

  const handleAuth = useCallback(async (e: unknown) => {
    if (!isHostAuth(e)) return false;
    await signOut();
    router.dismissTo('/host');
    return true;
  }, [signOut]);

  const load = useCallback(async () => {
    if (!hostCode) return;
    setLoadError(null);
    try {
      const d = await api.host.conference(hostCode);
      setData(d);
      setDraft(d.settings);
    } catch (e) {
      if (!(await handleAuth(e))) setLoadError(e);
    }
  }, [api, hostCode, handleAuth]);

  useEffect(() => {
    if (hostCode === null) router.dismissTo('/host');
    else if (hostCode) load();
  }, [hostCode, load]);

  const labels = useMemo(() => Object.fromEntries((data?.toolbar ?? []).map((b) => [b.value, b.label])), [data]);
  const grouped = useMemo(() => groupToolbar((data?.toolbar ?? []).map((b) => b.value)), [data]);

  if (loadError) return <Screen><LoadProblem error={loadError} onRetry={load} /></Screen>;
  if (!data || !draft || !hostCode) return <Screen><Loading text="Loading…" /></Screen>;

  const live = data.mode === 'live';
  const toggle = (v: string) => setDraft({ ...draft, toolbar: draft.toolbar.includes(v) ? draft.toolbar.filter((x) => x !== v) : [...draft.toolbar, v] });
  const setConfig = (k: string, v: string | number | boolean) => setDraft({ ...draft, config: { ...draft.config, [k]: v } });
  const kitConfigOn = draft.configSource === 'kit';

  async function save() {
    if (!draft || !hostCode) return;
    setError('');
    setStatus('');
    setBusy('save');
    try {
      const r = await api.host.saveConference(hostCode, { toolbar: draft.toolbar, config: draft.config, themeColors: draft.themeColors, configSource: draft.configSource });
      setDraft(r.settings);
      setStatus('Saved. Meetings joined from now on use these settings.');
    } catch (e) {
      if (!(await handleAuth(e))) setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function reset() {
    if (!hostCode) return;
    setError('');
    setStatus('');
    setBusy('reset');
    try {
      const r = await api.host.resetConference(hostCode);
      setDraft(r.settings);
      setStatus("Back to the use case's settings.");
    } catch (e) {
      if (!(await handleAuth(e))) setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const stage = draft.themeColors ? theme.colors.dark : '#111827';
  const accent = draft.themeColors ? theme.colors.primary : '#4b6790';

  return (
    <Screen>
      <Card>
        <H2>Toolbar buttons</H2>
        <Muted>The same buttons as Dashboard › Conference UI Settings. Sent with every join, on top of your account's saved settings.</Muted>
        {grouped.map(([name, values]) => (
          <View key={name} style={{ gap: 8, marginTop: 4 }}>
            <H3>{name}</H3>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {values.map((v) => {
                const on = draft.toolbar.includes(v);
                return (
                  <Chip
                    key={v}
                    label={labels[v] ?? v}
                    icon={on ? 'check' : 'plus'}
                    selected={on}
                    onPress={() => toggle(v)}
                    accessibilityLabel={`${labels[v] ?? v}, ${on ? 'on' : 'off'}`}
                    style={{ borderRadius: 999 }}
                  />
                );
              })}
            </View>
          </View>
        ))}
      </Card>

      <Card>
        <H2>Joining and video</H2>
        <Muted>Dashboard › Config Settings.</Muted>
        <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
          <Choice label="This kit's settings (below)" selected={kitConfigOn} onPress={() => setDraft({ ...draft, configSource: 'kit' })} />
          <Choice
            label={`My account's Config Settings${live ? '' : ' (with your own keys)'}`}
            selected={!kitConfigOn}
            disabled={!live}
            onPress={() => setDraft({ ...draft, configSource: 'account' })}
          />
        </View>
        {data.configOptions.map((o) => {
          if (o.kind === 'bool') {
            return <SwitchRow key={o.key} label={o.label} value={draft.config[o.key] === true} onValueChange={(v) => setConfig(o.key, v)} disabled={!kitConfigOn} />;
          }
          if (o.kind === 'int') {
            return (
              <View key={o.key} style={{ paddingVertical: 8 }}>
                <Stepper label={o.label} value={Number(draft.config[o.key] ?? 0)} min={o.min ?? 0} max={o.max ?? 100} onChange={(v) => setConfig(o.key, v)} disabled={!kitConfigOn} />
              </View>
            );
          }
          const current = String(draft.config[o.key] ?? '');
          return (
            <View key={o.key} style={{ gap: 8, paddingVertical: 8, opacity: kitConfigOn ? 1 : 0.55 }}>
              <Text style={{ color: t.text, fontSize: 16 }}>{o.label}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Chip label="Not set" selected={current === ''} disabled={!kitConfigOn} onPress={() => setConfig(o.key, '')} />
                {(o.values ?? []).map((v) => (
                  <Chip key={v} label={resolutionLabel(v)} selected={current === v} disabled={!kitConfigOn} onPress={() => setConfig(o.key, v)} />
                ))}
              </View>
            </View>
          );
        })}
        {['1080', '2160'].includes(String(draft.config.customResolution ?? '')) ? (
          <Muted style={{ fontSize: 14 }}>Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.</Muted>
        ) : null}
      </Card>

      <Card>
        <H2>Colours</H2>
        <SwitchRow label="Use this kit's theme colours in the meeting" value={draft.themeColors} onValueChange={(v) => setDraft({ ...draft, themeColors: v })} />
        <View style={{ flexDirection: 'row', gap: 8 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {[theme.colors.primary, theme.colors.dark, theme.colors.accent].map((c) => (
            <View key={c} style={{ width: 44, height: 28, borderRadius: 8, borderWidth: 1, borderColor: t.border, backgroundColor: c }} />
          ))}
        </View>
        <Muted style={{ fontSize: 14 }}>Sets ACCENT1_COLOR, SECONDARY_COLOR, ACCENT2_COLOR and BRAND_WATERMARK_BACKGROUND. Off: your account's Conference UI colours.</Muted>
      </Card>

      <Card>
        <H2>Preview</H2>
        <View style={{ borderRadius: 12, overflow: 'hidden', backgroundColor: stage, borderWidth: 1, borderColor: t.border }} accessible accessibilityRole="image" accessibilityLabel={`Meeting preview with ${draft.toolbar.length} toolbar buttons`}>
          <View style={{ flexDirection: 'row', gap: 6, padding: 10, height: 120 }}>
            <View style={{ flex: 1, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.1)' }} />
            <View style={{ flex: 1, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.1)' }} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, justifyContent: 'center', padding: 8, backgroundColor: 'rgba(0,0,0,0.35)' }}>
            {draft.toolbar.slice(0, 14).map((v, i) => (
              <View key={v} style={{ minWidth: 26, height: 26, paddingHorizontal: 4, borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: v === 'hangup' ? '#dc2626' : i === 0 ? accent : 'rgba(255,255,255,0.14)' }}>
                <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '700' }}>{(labels[v] ?? v).slice(0, 1)}</Text>
              </View>
            ))}
            {draft.toolbar.length > 14 ? (
              <View style={{ minWidth: 26, height: 26, paddingHorizontal: 4, borderRadius: 7, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.14)' }}>
                <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '700' }}>+{draft.toolbar.length - 14}</Text>
              </View>
            ) : null}
          </View>
        </View>
        <Muted style={{ fontSize: 14 }}>{draft.toolbar.length} buttons · meeting options: {draft.meetingOptions.join(', ') || 'none'}</Muted>
        <Muted style={{ fontSize: 14 }}>In this app the meeting takes these buttons from its join token; recording, live streaming, tile view, invite and video sharing also become the Meet Hour SDK's feature flags.</Muted>
      </Card>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {status ? <Alert>{status}</Alert> : null}
      <Button title="Save meeting settings" icon="save" onPress={save} busy={busy === 'save'} disabled={busy !== null} />
      <Button title="Use the use case's settings" variant="ghost" onPress={reset} busy={busy === 'reset'} disabled={busy !== null} />
    </Screen>
  );
}

function Choice({ label, selected, onPress, disabled }: { label: string; selected: boolean; onPress: () => void; disabled?: boolean }) {
  const { t } = useKit();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ selected, disabled: !!disabled }}
      accessibilityLabel={label}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: selected ? 2 : 1,
        borderColor: selected ? t.primary : t.border, backgroundColor: selected ? t.primarySoft : pressed ? t.surface : t.card, opacity: disabled ? 0.5 : 1,
      })}
    >
      <Icon name={selected ? 'check-circle' : 'circle'} size={20} color={selected ? t.link : t.muted} />
      <Text style={{ color: t.text, fontSize: 16, flex: 1 }}>{label}</Text>
    </Pressable>
  );
}
