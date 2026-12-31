// The guest's meeting: asks the kit API for a join answer (POST /bookings/{id}/join) and opens the person's own meeting
// link in the in-app browser, where the Meet Hour web conference runs. Not admitted yet: back to the waiting room; not
// paid yet (402): the payment step. Use cases that sell (live shopping, fundraising) keep the shop on this screen: close
// the browser, shop, and rejoin.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useKit } from '../KitContext';
import { useNav } from '../nav';
import { isPaymentRequired, type Join } from '../lib/api';
import { getBookingToken } from '../lib/storage';
import { meetingModel, visitModel } from '../lib/screens';
import { useMounted } from '../hooks';
import { MeetingView, useMeeting } from '../components/Meeting';
import { JoinProblem } from '../components/problems';
import { Shop } from '../components/Shop';
import { Screen } from '../components/Screen';
import { Loading } from '../components/ui';

export default function Visit() {
  const { id } = useParams<{ id: string }>();
  const { api, useCase: u, payments, t, apiBase } = useKit();
  const nav = useNav();
  const mounted = useMounted();
  const m = visitModel(u, payments);
  const [buyer, setBuyer] = useState<{ name: string; email: string } | null>(null);
  const sells = m.shopButton !== null;

  const meeting = useMeeting({
    autoOpen: true,
    toolbarColor: t.primary,
    fetchJoin: async (): Promise<Join> => (await api.join(id, await getBookingToken(id))).join,
    handle: (err) => {
      if (err.code === 'not_admitted') {
        nav.replace(`/waiting/${encodeURIComponent(id)}`);
        return true;
      }
      if (isPaymentRequired(err)) {
        // Paid bookings: not paid yet, so the payment step.
        nav.replace(`/pay/${encodeURIComponent(id)}`);
        return true;
      }
      return false;
    },
  });

  // The shop's order form starts with the booking's name and e-mail.
  useEffect(() => {
    if (!sells) return;
    getBookingToken(id).then((token) => api.booking(id, token)).then(
      (r) => mounted.current && setBuyer({ name: r.booking.name, email: r.booking.email }),
      () => undefined,
    );
  }, [sells, api, id, mounted]);

  const leave = async () => {
    await meeting.leave();
    nav.replace(`/ended?who=guest&id=${encodeURIComponent(id)}`);
  };

  return (
    <Screen title={m.title} back="/">
      {meeting.problem ? (
        <JoinProblem error={meeting.problem} useCase={u} apiBase={apiBase} onRetry={meeting.retry} onBack={() => nav.backTo('/')} backLabel="Back to home"
          onPay={() => nav.replace(`/pay/${encodeURIComponent(id)}`)} />
      ) : !meeting.join ? (
        <Loading text={m.opening} />
      ) : (
        <MeetingView
          title={m.title}
          state={meeting.state}
          meeting={meetingModel(meeting.join)}
          labels={m}
          shop={sells ? <Shop prefill={buyer} /> : null}
          onOpen={meeting.openNow}
          onLeave={leave}
        />
      )}
    </Screen>
  );
}
