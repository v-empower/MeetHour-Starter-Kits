import { Routes } from '@angular/router';
import { HomePage } from './pages/home';
import { BookPage } from './pages/book';
import { WaitingPage } from './pages/waiting';
import { VisitPage } from './pages/visit';
import { HostPage } from './pages/host';
import { HostSessionPage } from './pages/host-session';
import { NotFoundPage } from './pages/not-found';

export const routes: Routes = [
  { path: '', component: HomePage },
  { path: 'book', component: BookPage, title: 'Book' },
  { path: 'visit/:id/waiting', component: WaitingPage, title: 'Waiting room' },
  { path: 'visit/:id', component: VisitPage, title: 'Video call' },
  { path: 'host', component: HostPage, title: 'Host dashboard' },
  { path: 'host/session/:id', component: HostSessionPage, title: 'Host' },
  { path: '**', component: NotFoundPage, title: 'Not found' },
];
