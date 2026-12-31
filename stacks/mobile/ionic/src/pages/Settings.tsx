// Settings: the kit server's address (kit.config.json apiUrl, else localhost / 10.0.2.2 on apiPort; set your computer's
// address here when the app runs on a phone), a health check, and light / dark.
import { useState } from 'react';
import { IonSegment, IonSegmentButton, IonLabel } from '@ionic/react';
import { useKit } from '../KitContext';
import { errorMessage, type Mode } from '../lib/api';
import type { SchemeChoice } from '../lib/storage';
import { Screen } from '../components/Screen';
import { Alert, Button, Card, Field, H2, KeyValue, Muted } from '../components/ui';

export default function Settings() {
  const { apiBase, defaultApiBase, apiUrlSetting, setApiUrl, api, schemeChoice, setSchemeChoice, theme, useCase, source, mode, appName } = useKit();
  const [url, setUrl] = useState(apiUrlSetting);
  const [health, setHealth] = useState<{ mode: Mode; theme: string; useCase: string; version: string } | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');

  async function check() {
    setBusy(true);
    setProblem('');
    setHealth(null);
    try {
      setHealth(await api.health());
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function save(next: string) {
    await setApiUrl(next);
    setUrl(next);
    setHealth(null);
    setProblem('');
    setSaved(next.trim() ? 'Saved. The app now talks to this address.' : 'Back to the address from kit.config.json.');
  }

  return (
    <Screen title="Settings" back="/">
      <div className="kit-stack" data-testid="settings">
        <Card>
          <H2>Kit server</H2>
          <Muted>The kit's web app serves the API this app uses. Now: {apiBase}</Muted>
          <Field label="Server address" value={url} onChange={setUrl} type="url" inputMode="url" autocomplete="off" onEnter={() => save(url)} />
          <Muted small>Empty uses kit.config.json: {defaultApiBase}. On a phone, use your computer's address, for example http://192.168.1.20:3000.</Muted>
          <Button title="Save" onClick={() => save(url)} disabled={url.trim() === apiUrlSetting} />
          {apiUrlSetting ? <Button title="Use kit.config.json" variant="ghost" onClick={() => save('')} /> : null}
          <Button title="Check the connection" variant="secondary" iconName="refresh-cw" onClick={check} busy={busy} />
          {saved ? <Alert>{saved}</Alert> : null}
          {problem ? <Alert tone="error">{problem}</Alert> : null}
          {health ? <KeyValue rows={[['Mode', health.mode], ['Theme', health.theme], ['Use case', health.useCase], ['Version', health.version]]} /> : null}
        </Card>
        <Card>
          <H2>Appearance</H2>
          <IonSegment value={schemeChoice} onIonChange={(e) => setSchemeChoice(String(e.detail.value) as SchemeChoice)}>
            <IonSegmentButton value="system"><IonLabel>System</IonLabel></IonSegmentButton>
            <IonSegmentButton value="light"><IonLabel>Light</IonLabel></IonSegmentButton>
            <IonSegmentButton value="dark"><IonLabel>Dark</IonLabel></IonSegmentButton>
          </IonSegment>
        </Card>
        <Card>
          <H2>This kit</H2>
          <KeyValue rows={[
            ['App', appName],
            ['Theme', theme.name],
            ['Use case', useCase.name],
            ['Mode', mode ?? 'not known yet'],
            ['From', source === 'server' ? 'the kit server' : 'the copy in the app (server not reached)'],
          ]} />
          <Muted small>Meetings open in the in-app browser on the Meet Hour web conference (there is no Meet Hour Capacitor plugin yet).</Muted>
        </Card>
      </div>
    </Screen>
  );
}
