import { Routes } from '@angular/router';
import { ownerGuard } from './core/owner.guard';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login/login').then((m) => m.Login), title: 'Vigie · Connexion' },
  {
    path: 'live/:id',
    canActivate: [ownerGuard],
    loadComponent: () => import('./pages/live/live').then((m) => m.Live),
    title: 'Vigie · Live',
  },
  {
    path: '',
    canActivate: [ownerGuard],
    loadComponent: () => import('./pages/shell/shell').then((m) => m.Shell),
    children: [
      { path: '', loadComponent: () => import('./pages/home/home').then((m) => m.Home), title: 'Vigie' },
      { path: 'events', loadComponent: () => import('./pages/events/events').then((m) => m.Events), title: 'Vigie · Événements' },
      {
        path: 'events/:id',
        loadComponent: () => import('./pages/event-detail/event-detail').then((m) => m.EventDetail),
        title: 'Vigie · Événement',
      },
      { path: 'settings', loadComponent: () => import('./pages/settings/settings').then((m) => m.Settings), title: 'Vigie · Réglages' },
    ],
  },
  { path: '**', redirectTo: '' },
];
