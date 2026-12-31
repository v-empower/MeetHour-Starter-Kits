import type { Metadata } from 'next';
import Shell from '@/components/Shell';
import Waiting from './Waiting';
import { env, mode, payments, useCase, vars } from '@/lib/kit';

export const metadata: Metadata = { title: 'Waiting room' };

export default async function WaitingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = useCase();
  return (
    <Shell>
      <div className="page"><div className="wrap">
        <Waiting id={id} admit={u.admit} flow={u.flow} copy={{ ...u.copy.waiting, done: u.copy.book.done, doneText: u.copy.book.doneText }} vars={vars()} timezone={env.timezone}
          payments={payments()} payCopy={u.copy.pay ?? {}} demoNote={mode() === 'demo' ? u.copy.demo?.booked ?? null : null} />
      </div></div>
    </Shell>
  );
}
