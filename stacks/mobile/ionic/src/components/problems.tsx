// Why something could not load, and what to do about it: the kit server is not reachable, demo meetings are switched
// off, the Meet Hour plan lacks a feature (plan_required), the booking is not paid (payment_required), it is too early
// to join, the meeting could not open.
import type { ReactNode } from 'react';
import { isPlanRequired, isUnreachable, KitApiError, planName, planRequiredMessage } from '../lib/api';
import { payCopy } from '../lib/features';
import type { UseCase } from '../lib/kit';
import { Body, Button, Card, H2, Ico, Mono, Muted } from './ui';

function Panel({ iconName, title, children, actions }: { iconName: string; title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <Card>
      <div role="alert" className="kit-stack">
        <Ico name={iconName} />
        <H2>{title}</H2>
        {children}
      </div>
      {actions ? <div className="kit-stack">{actions}</div> : null}
    </Card>
  );
}

/** The kit server did not answer: shows the URL the app tried and how to point it elsewhere. */
export function ServerUnreachable({ error, apiBase, bundled, onRetry, onSettings }: {
  error?: KitApiError | null; apiBase: string; bundled?: boolean; onRetry?: () => void; onSettings?: () => void;
}) {
  return (
    <Panel
      iconName="wifi-off"
      title="Can't reach the kit server"
      actions={
        <>
          {onRetry ? <Button title="Try again" iconName="refresh-cw" onClick={onRetry} /> : null}
          {onSettings ? <Button title="Change the server address" variant="ghost" iconName="settings" onClick={onSettings} /> : null}
        </>
      }
    >
      <Muted>The app tried:</Muted>
      <Mono>{error?.url || apiBase}</Mono>
      <Muted>
        Start the kit's web app (it serves the kit API), then try again. On a phone, set the server address in Settings (or
        "apiUrl" in mobile/kit.config.json) to your computer's address and the web app's port, for example
        http://192.168.1.20:3000.
      </Muted>
      {bundled ? <Muted>Until it answers, the app shows the theme and texts packaged in it; the kit server's own (.env) win once it is reachable.</Muted> : null}
    </Panel>
  );
}

/** Any error from joining a meeting, with the right panel for it. */
export function JoinProblem({ error, useCase, apiBase, onRetry, onBack, backLabel, onPay }: {
  error: KitApiError; useCase: UseCase; apiBase: string; onRetry?: () => void; onBack: () => void; backLabel: string; onPay?: () => void;
}) {
  const back = <Button title={backLabel} variant="ghost" onClick={onBack} />;
  if (error.code === 'network' || error.code === 'timeout') return <ServerUnreachable error={error} apiBase={apiBase} onRetry={onRetry} />;
  if (error.code === 'demo_unavailable') {
    return (
      <Panel iconName="video-off" title="Demo meetings are not available right now" actions={back}>
        {error.message ? <Muted>{error.message}</Muted> : null}
        <Body>
          Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in the kit server's .env (Meet
          Hour dashboard › Developers) and restart it. Everything else in this kit works the same.
        </Body>
      </Panel>
    );
  }
  if (error.code === 'plan_required') return <PlanRequired error={error} actions={back} />;
  if (error.code === 'payment_required' || error.status === 402) {
    const copy = payCopy(useCase);
    return (
      <Panel iconName="credit-card" title={copy.required} actions={<>{onPay ? <Button title={copy.title} iconName="credit-card" onClick={onPay} /> : null}{back}</>}>
        {error.message && error.message !== copy.required ? <Muted>{error.message}</Muted> : null}
      </Panel>
    );
  }
  const early = error.code === 'too_early';
  const startsAt = typeof error.body.startsAt === 'string' ? new Date(error.body.startsAt) : null;
  return (
    <Panel
      iconName={early ? 'clock' : 'alert-triangle'}
      title={early ? 'It is a little early' : error.code === 'ended' ? 'This has ended' : 'The meeting could not open'}
      actions={<>{onRetry ? <Button title="Try again" iconName="refresh-cw" onClick={onRetry} /> : null}{back}</>}
    >
      <Muted>{error.message}</Muted>
      {early && startsAt && !Number.isNaN(startsAt.getTime()) ? (
        <Body>Come back a few minutes before {startsAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</Body>
      ) : null}
    </Panel>
  );
}

/** 402 plan_required (live mode): the kit's Meet Hour account needs another plan for this use case. */
export function PlanRequired({ error, actions }: { error: KitApiError; actions?: ReactNode }) {
  const name = planName(error.body.plan);
  return (
    <Panel iconName="lock" title={name ? `Needs the Meet Hour ${name} plan` : 'Needs another Meet Hour plan'} actions={actions}>
      <Body>{planRequiredMessage(error)}</Body>
      <Muted>
        The kit's Meet Hour account does not have this feature. Upgrade the account (Meet Hour dashboard › Plans), or try
        the kit in demo mode, which works without any plan.
      </Muted>
    </Panel>
  );
}

/** A load error on a regular screen: the unreachable panel for network failures, the message otherwise. */
export function LoadProblem({ error, apiBase, onRetry }: { error: unknown; apiBase: string; onRetry?: () => void }) {
  if (isUnreachable(error)) return <ServerUnreachable error={error} apiBase={apiBase} onRetry={onRetry} />;
  if (isPlanRequired(error)) return <PlanRequired error={error} />;
  const message = error instanceof Error ? error.message : String(error);
  return (
    <Panel iconName="alert-triangle" title="Something went wrong" actions={onRetry ? <Button title="Try again" iconName="refresh-cw" onClick={onRetry} /> : null}>
      <Muted>{message}</Muted>
    </Panel>
  );
}
