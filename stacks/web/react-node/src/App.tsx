// The kit's pages (the same addresses as the server answers in server/html.ts).
import { useEffect, useRef } from 'react';
import { Route, Routes, useLocation, useNavigationType } from 'react-router';
import { KitContext, type KitData } from './kit-data';
import Home from './pages/Home';
import BookPage from './pages/book/BookPage';
import WaitingPage from './pages/waiting/WaitingPage';
import VisitPage from './pages/visit/VisitPage';
import HostPage from './pages/host/HostPage';
import HostSessionPage from './pages/host-session/HostSessionPage';
import NotFound from './pages/NotFound';

/** A new page starts at the top (or at its #anchor); back and forward keep the browser's scroll position. */
function ScrollOnNavigate() {
  const { pathname, hash } = useLocation();
  const type = useNavigationType();
  const last = useRef(pathname + hash);
  useEffect(() => {
    if (last.current === pathname + hash) return;
    last.current = pathname + hash;
    if (type === 'POP') return;
    if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname, hash, type]);
  return null;
}

export default function App({ data }: { data: KitData }) {
  return (
    <KitContext.Provider value={data}>
      <ScrollOnNavigate />
      <Routes>
        <Route path="/" element={<Home />} caseSensitive />
        <Route path="/book" element={<BookPage />} caseSensitive />
        <Route path="/visit/:id/waiting" element={<WaitingPage />} caseSensitive />
        <Route path="/visit/:id" element={<VisitPage />} caseSensitive />
        <Route path="/host" element={<HostPage />} caseSensitive />
        <Route path="/host/session/:id" element={<HostSessionPage />} caseSensitive />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </KitContext.Provider>
  );
}
