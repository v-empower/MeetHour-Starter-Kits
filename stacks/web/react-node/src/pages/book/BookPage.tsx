import Shell from '../../components/Shell';
import BookForm from './BookForm';
import { useFill, useKit, usePageTitle } from '../../kit-data';

export default function BookPage() {
  const { useCase: u, vars, timezone } = useKit();
  const fill = useFill();
  usePageTitle('Book');
  return (
    <Shell>
      <div className="page"><div className="wrap">
        <div className="page-head"><div><h1>{fill(u.flow === 'queue' ? u.copy.cta : u.copy.book.title)}</h1><p className="muted" style={{ margin: '8px 0 0' }}>{fill(u.copy.book.intro)}</p></div></div>
        <BookForm flow={u.flow} copy={u.copy.book} vars={vars} timezone={timezone} />
      </div></div>
    </Shell>
  );
}
