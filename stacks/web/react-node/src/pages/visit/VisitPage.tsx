import { useParams } from 'react-router';
import Shell from '../../components/Shell';
import NotFound from '../NotFound';
import Visit from './Visit';
import { useKit, usePageTitle, validId } from '../../kit-data';

export default function VisitPage() {
  const id = validId(useParams().id);
  const { useCase: u, vars, payments: p } = useKit();
  const shop = p?.mode === 'products' ? { copy: u.copy.shop ?? {}, pay: u.copy.pay ?? {}, provider: p.provider, icon: u.key === 'fundraising' ? 'heart' : 'shopping-bag' } : null;
  usePageTitle(id ? 'Video call' : 'Not found');
  if (!id) return <NotFound />;
  return (
    <Shell>
      <div className="page"><div className="wrap">
        <Visit key={id} id={id} copy={u.copy.visit} vars={vars} shop={shop} />
      </div></div>
    </Shell>
  );
}
