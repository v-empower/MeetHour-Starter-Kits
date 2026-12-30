import type { Metadata } from 'next';
import Shell from '@/components/Shell';
import HostVisit from './HostVisit';
import { useCase } from '@/lib/kit';

export const metadata: Metadata = { title: 'Host' };

export default async function HostSessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = useCase();
  return <Shell><div className="page"><div className="wrap"><HostVisit id={id} hostLabel={u.hostLabel} /></div></div></Shell>;
}
