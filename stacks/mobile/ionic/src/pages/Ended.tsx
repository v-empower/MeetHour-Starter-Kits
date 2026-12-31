// After the meeting: the use case's goodbye text and the way back (home for guests, the dashboard for hosts).
import { useLocation } from 'react-router-dom';
import { useKit } from '../KitContext';
import { useNav } from '../nav';
import { hasBooking } from '../lib/kit';
import { Screen } from '../components/Screen';
import { Button, Card, H1, Ico, Muted } from '../components/ui';

export default function Ended() {
  const query = new URLSearchParams(useLocation().search);
  const who = query.get('who');
  const id = query.get('id');
  const { useCase: u, f } = useKit();
  const nav = useNav();
  const host = who === 'host';
  return (
    <Screen header={false}>
      <div className="kit-ended">
        <Card>
          <div className="kit-stack">
            <Ico name="check" />
            <H1>{f(u.copy.visit.ended)}</H1>
            <Muted>{host ? `You left the ${u.session.noun}. ${u.guestLabel}s who are still in it can carry on until it ends.` : `You can close the app, or book another ${u.session.noun}.`}</Muted>
            {host ? (
              <Button title="Back to the dashboard" onClick={() => nav.backTo('/host')} />
            ) : (
              <>
                <Button title="Back to home" onClick={() => nav.backTo('/')} />
                {id ? <Button title="Rejoin" variant="ghost" iconName="video" onClick={() => nav.replace(`/visit/${encodeURIComponent(id)}`)} /> : null}
                {hasBooking(u) ? <Button title={f(u.copy.cta)} variant="ghost" onClick={() => nav.replace('/book')} /> : null}
              </>
            )}
          </div>
        </Card>
      </div>
    </Screen>
  );
}
