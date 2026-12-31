// Why something could not load, and what to do about it: the kit server is not reachable, demo meetings are switched
// off, the Meet Hour plan lacks a feature (plan_required), the booking is not paid (payment_required), it is too early
// to join, the meeting could not open.
import { View } from 'react-native';
import { router } from '../nav';
import { isPlanRequired, isUnreachable, KitApiError, planName, planRequiredMessage } from '../api';
import { useKit } from '../kit-context';
import { payCopy } from '../features';
import { Body, Button, Card, H2, Icon, Mono, Muted } from './ui';

function Panel({ icon, title, children, actions }: { icon: string; title: string; children: React.ReactNode; actions: React.ReactNode }) {
  const { t } = useKit();
  return (
    <Card style={{ gap: 12 }}>
      <View accessibilityRole="alert" style={{ gap: 12 }}>
        <View style={{ width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.primarySoft }}>
          <Icon name={icon} color={t.link} />
        </View>
        <H2>{title}</H2>
        {children}
      </View>
      <View style={{ gap: 10, marginTop: 4 }}>{actions}</View>
    </Card>
  );
}

/** The kit server did not answer: shows the URL the app tried and how to point it elsewhere. */
export function ServerUnreachable({ error, onRetry }: { error?: KitApiError | null; onRetry?: () => void }) {
  const { apiBase, source } = useKit();
  const tried = error?.url || apiBase;
  return (
    <Panel
      icon="wifi-off"
      title="Can't reach the kit server"
      actions={onRetry ? <Button title="Try again" icon="refresh-cw" onPress={onRetry} /> : null}
    >
      <Muted>The app tried:</Muted>
      <Mono>{tried}</Mono>
      <Muted>
        Start the kit's web app (it serves the kit API), then try again. On a phone, set "apiUrl" in mobile/kit.config.json
        to your computer's address and the web app's port, for example http://192.168.1.20:3000.
      </Muted>
      {source === 'bundled' ? <Muted>Until it answers, the app shows the theme and texts packaged in it; the kit server's own (.env) win once it is reachable.</Muted> : null}
    </Panel>
  );
}

/** 503 demo_unavailable: the kit runs in demo mode and Meet Hour's demo meetings are switched off. */
export function DemoUnavailable({ message, backTo = '/' }: { message?: string; backTo?: '/' | '/host' }) {
  return (
    <Panel
      icon="video-off"
      title="Demo meetings are not available right now"
      actions={<Button title={backTo === '/host' ? 'Back to the dashboard' : 'Back to home'} variant="ghost" onPress={() => router.dismissTo(backTo)} />}
    >
      {message ? <Muted>{message}</Muted> : null}
      <Body>
        Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in the kit server's .env (Meet
        Hour dashboard › Developers) and restart it. Everything else in this kit works the same.
      </Body>
    </Panel>
  );
}

/** 402 plan_required (live mode): the kit's Meet Hour account needs another plan for this use case. */
export function PlanRequired({ error, backTo = '/' }: { error: KitApiError; backTo?: '/' | '/host' }) {
  const name = planName(error.body.plan);
  return (
    <Panel
      icon="lock"
      title={name ? `Needs the Meet Hour ${name} plan` : 'Needs another Meet Hour plan'}
      actions={<Button title={backTo === '/host' ? 'Back to the dashboard' : 'Back to home'} variant="ghost" onPress={() => router.dismissTo(backTo)} />}
    >
      <Body>{planRequiredMessage(error)}</Body>
      <Muted>
        The kit's Meet Hour account does not have this feature. Upgrade the account (Meet Hour dashboard › Plans), or try
        the kit in demo mode, which works without any plan.
      </Muted>
    </Panel>
  );
}

/** 402 payment_required: the booking must be paid first. */
export function PaymentRequired({ error, onPay }: { error: KitApiError; onPay?: () => void }) {
  const { useCase } = useKit();
  const copy = payCopy(useCase);
  return (
    <Panel
      icon="credit-card"
      title={copy.required}
      actions={
        <>
          {onPay ? <Button title={copy.title} icon="credit-card" onPress={onPay} /> : null}
          <Button title="Back to home" variant="ghost" onPress={() => router.dismissTo('/')} />
        </>
      }
    >
      {error.message && error.message !== copy.required ? <Muted>{error.message}</Muted> : null}
    </Panel>
  );
}

/** Any error from joining a meeting, with the right panel for it. */
export function JoinProblem({ error, onRetry, backTo = '/', onPay }: { error: KitApiError; onRetry?: () => void; backTo?: '/' | '/host'; onPay?: () => void }) {
  if (error.code === 'network' || error.code === 'timeout') return <ServerUnreachable error={error} onRetry={onRetry} />;
  if (error.code === 'demo_unavailable') return <DemoUnavailable message={error.message} backTo={backTo} />;
  if (error.code === 'plan_required') return <PlanRequired error={error} backTo={backTo} />;
  if (error.code === 'payment_required' || error.status === 402) return <PaymentRequired error={error} onPay={onPay} />;
  const early = error.code === 'too_early';
  const startsAt = typeof error.body.startsAt === 'string' ? new Date(error.body.startsAt) : null;
  return (
    <Panel
      icon={early ? 'clock' : 'alert-triangle'}
      title={early ? 'It is a little early' : error.code === 'ended' ? 'This has ended' : 'The meeting could not open'}
      actions={
        <>
          {onRetry ? <Button title="Try again" icon="refresh-cw" onPress={onRetry} /> : null}
          <Button title={backTo === '/host' ? 'Back to the dashboard' : 'Back to home'} variant="ghost" onPress={() => router.dismissTo(backTo)} />
        </>
      }
    >
      <Muted>{error.message}</Muted>
      {early && startsAt && !Number.isNaN(startsAt.getTime()) ? (
        <Body>Come back a few minutes before {startsAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</Body>
      ) : null}
    </Panel>
  );
}

/** A load error on a regular screen: the unreachable panel for network failures, the message otherwise. */
export function LoadProblem({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  if (isUnreachable(error)) return <ServerUnreachable error={error} onRetry={onRetry} />;
  if (isPlanRequired(error)) return <PlanRequired error={error} />;
  const message = error instanceof Error ? error.message : String(error);
  return (
    <Panel icon="alert-triangle" title="Something went wrong" actions={onRetry ? <Button title="Try again" icon="refresh-cw" onPress={onRetry} /> : null}>
      <Muted>{message}</Muted>
    </Panel>
  );
}
