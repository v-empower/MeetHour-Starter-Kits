import { useParams } from 'react-router';
import Shell from '../../components/Shell';
import NotFound from '../NotFound';
import HostVisit from './HostVisit';
import { useKit, usePageTitle, validId } from '../../kit-data';

export default function HostSessionPage() {
  const id = validId(useParams().id);
  const { useCase: u } = useKit();
  usePageTitle(id ? 'Host' : 'Not found');
  if (!id) return <NotFound />;
  return <Shell><div className="page"><div className="wrap"><HostVisit key={id} id={id} hostLabel={u.hostLabel} observerCopy={u.copy.observer} /></div></div></Shell>;
}
