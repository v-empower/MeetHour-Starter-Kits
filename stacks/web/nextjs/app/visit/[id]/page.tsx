import type { Metadata } from 'next';
import Shell from '@/components/Shell';
import Visit from './Visit';
import { useCase, vars } from '@/lib/kit';

export const metadata: Metadata = { title: 'Video call' };

export default async function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = useCase();
  return (
    <Shell>
      <div className="page"><div className="wrap">
        <Visit id={id} copy={u.copy.visit} vars={vars()} />
      </div></div>
    </Shell>
  );
}
