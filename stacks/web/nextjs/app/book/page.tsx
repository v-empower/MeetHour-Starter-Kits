import type { Metadata } from 'next';
import Shell from '@/components/Shell';
import BookForm from './BookForm';
import { env, fill, useCase, vars } from '@/lib/kit';

export const metadata: Metadata = { title: 'Book' };

export default function BookPage() {
  const u = useCase();
  return (
    <Shell>
      <div className="page"><div className="wrap">
        <div className="page-head"><div><h1>{fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title)}</h1><p className="muted" style={{ margin: '8px 0 0' }}>{fill(u.copy.book.intro)}</p></div></div>
        <BookForm flow={u.flow} copy={u.copy.book} vars={vars()} timezone={env.timezone} />
      </div></div>
    </Shell>
  );
}
