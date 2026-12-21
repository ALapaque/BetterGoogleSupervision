import { Routes } from '@angular/router';
import { ownerGuard } from './core/owner.guard';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login/login').then((m) => m.Login), title: 'Vigie · Connexion' },
  {
    path: '',
    canActivate: [ownerGuard],
    children: [
      { path: '', loadComponent: () => import('./pages/home/home').then((m) => m.Home), title: 'Vigie' },
      { path: 'live/:id', loadComponent: () => import('./pages/live/live').then((m) => m.Live), title: 'Vigie · Live' },
    ],
  },
  { path: '**', redirectTo: '' },
];
