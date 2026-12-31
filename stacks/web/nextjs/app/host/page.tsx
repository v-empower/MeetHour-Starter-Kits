import type { Metadata } from 'next';
import { Suspense } from 'react';
import Shell from '@/components/Shell';
import HostDashboard from './HostDashboard';
import { env, fill, mode, payments, theme, useCase, vars } from '@/lib/kit';

export const metadata: Metadata = { title: 'Host dashboard' };

export default function HostPage() {
  const u = useCase();
  return (
    <Shell>
      <div className="page"><div className="wrap">
        <Suspense fallback={<p className="muted">Loading…</p>}><HostDashboard title={fill(u.copy.host.title)} flow={u.flow} admit={u.admit} copy={u.copy.host} vars={vars()} timezone={env.timezone}
          hint={mode() === 'demo' ? env.hostCode : null} hostLabel={u.hostLabel} guestLabel={u.guestLabel} session={u.session} live={mode() === 'live'}
          colors={{ primary: theme().colors.primary, dark: theme().colors.dark, accent: theme().colors.accent }}
          sells={payments()?.mode === 'products'} observer={Boolean(u.observer)} planBadge={u.plan === 'webinar' ? u.copy.plan?.webinar ?? null : null}
          shopCopy={u.copy.shop} payCopy={u.copy.pay} observerCopy={u.copy.observer} scheduledLabel={u.copy.demo?.scheduled} /></Suspense>
      </div></div>
    </Shell>
  );
}
