import type { Metadata } from 'next';
import Shell from '@/components/Shell';
import Visit from './Visit';
import { payments, useCase, vars } from '@/lib/kit';

export const metadata: Metadata = { title: 'Video call' };

export default async function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = useCase();
  const p = payments();
  const shop = p?.mode === 'products' ? { copy: u.copy.shop ?? {}, pay: u.copy.pay ?? {}, provider: p.provider, icon: u.key === 'fundraising' ? 'heart' : 'shopping-bag' } : null;
  return (
    <Shell>
      <div className="page"><div className="wrap">
        <Visit id={id} copy={u.copy.visit} vars={vars()} shop={shop} />
      </div></div>
    </Shell>
  );
}
