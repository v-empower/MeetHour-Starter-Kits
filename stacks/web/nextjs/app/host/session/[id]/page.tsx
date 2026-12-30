import type { Metadata } from 'next';
import { Suspense } from 'react';
import Shell from '@/components/Shell';
import HostVisit from './HostVisit';
import { useCase } from '@/lib/kit';

export const metadata: Metadata = { title: 'Host' };

export default async function HostSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = useCase();
  return <Shell><div className="page"><div className="wrap"><Suspense fallback={<p className="muted">Starting…</p>}><HostVisit id={id} hostLabel={u.hostLabel} observerCopy={u.copy.observer} /></Suspense></div></div></Shell>;
}
