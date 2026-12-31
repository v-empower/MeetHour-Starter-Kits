// App frame: the kit (theme, texts, API) for every screen, light or dark, and Ionic's screen stack.
import { IonApp, IonRouterOutlet, IonSpinner } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { Redirect, Route } from 'react-router-dom';
import { KitProvider, useKit } from './KitContext';
import Home from './pages/Home';
import Book from './pages/Book';
import Waiting from './pages/Waiting';
import Pay from './pages/Pay';
import Visit from './pages/Visit';
import Ended from './pages/Ended';
import Host from './pages/Host';
import HostSession from './pages/HostSession';
import HostList from './pages/HostList';
import Settings from './pages/Settings';

function Screens() {
  const { booted } = useKit();
  return (
    <>
      <IonReactRouter>
        <IonRouterOutlet>
          <Route exact path="/" component={Home} />
          <Route exact path="/book" component={Book} />
          <Route exact path="/waiting/:id" component={Waiting} />
          <Route exact path="/pay/:id" component={Pay} />
          <Route exact path="/visit/:id" component={Visit} />
          <Route exact path="/ended" component={Ended} />
          <Route exact path="/host" component={Host} />
          <Route exact path="/host/session/:id" component={HostSession} />
          <Route exact path="/host/:kind(contacts|recordings|webhooks)" component={HostList} />
          <Route exact path="/settings" component={Settings} />
          <Route render={() => <Redirect to="/" />} />
        </IonRouterOutlet>
      </IonReactRouter>
      {booted ? null : (
        // A plain cover for the moment it takes the kit server to say which theme this kit has (no flash of the
        // bundled theme when the server's .env picks another one).
        <div className="kit-cover" aria-label="Loading"><IonSpinner name="crescent" /></div>
      )}
    </>
  );
}

export default function App() {
  return (
    <IonApp>
      <KitProvider>
        <Screens />
      </KitProvider>
    </IonApp>
  );
}
