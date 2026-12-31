import Shell from '../../components/Shell';
import HostDashboard from './HostDashboard';
import { useFill, useKit, usePageTitle } from '../../kit-data';

export default function HostPage() {
  const { useCase: u, vars, timezone, hostHint, mode, theme, payments } = useKit();
  const fill = useFill();
  usePageTitle('Host dashboard');
  return (
    <Shell>
      <div className="page"><div className="wrap">
        <HostDashboard title={fill(u.copy.host.title)} flow={u.flow} admit={u.admit} copy={u.copy.host} vars={vars} timezone={timezone}
          hint={hostHint} hostLabel={u.hostLabel} guestLabel={u.guestLabel} session={u.session} live={mode === 'live'}
          colors={{ primary: theme.colors.primary, dark: theme.colors.dark, accent: theme.colors.accent }}
          sells={payments?.mode === 'products'} observer={Boolean(u.observer)} planBadge={u.plan === 'webinar' ? u.copy.plan?.webinar ?? null : null}
          shopCopy={u.copy.shop} payCopy={u.copy.pay} observerCopy={u.copy.observer} scheduledLabel={u.copy.demo?.scheduled} />
      </div></div>
    </Shell>
  );
}
