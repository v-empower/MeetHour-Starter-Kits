import { useParams } from 'react-router';
import Shell from '../../components/Shell';
import NotFound from '../NotFound';
import Waiting from './Waiting';
import { useKit, usePageTitle, validId } from '../../kit-data';

export default function WaitingPage() {
  const id = validId(useParams().id);
  const { useCase: u, vars, timezone, payments, mode } = useKit();
  usePageTitle(id ? 'Waiting room' : 'Not found');
  if (!id) return <NotFound />;
  return (
    <Shell>
      <div className="page"><div className="wrap">
        <Waiting key={id} id={id} admit={u.admit} flow={u.flow} copy={{ ...u.copy.waiting, done: u.copy.book.done, doneText: u.copy.book.doneText }} vars={vars} timezone={timezone}
          payments={payments} payCopy={u.copy.pay ?? {}} demoNote={mode === 'demo' ? u.copy.demo?.booked ?? null : null} />
      </div></div>
    </Shell>
  );
}
