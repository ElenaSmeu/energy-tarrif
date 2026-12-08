import { Routes } from '@angular/router';
import { authGuard, loginRedirectGuard } from './core/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [loginRedirectGuard],
    loadComponent: () => import('./pages/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./layout/shell/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
      {
        path: 'dashboard',
        loadComponent: () => import('./pages/dashboard/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'alerts',
        loadComponent: () => import('./pages/alerts/alerts.component').then((m) => m.AlertsComponent),
      },
      {
        path: 'appliances',
        loadComponent: () => import('./pages/appliances/appliances.component').then((m) => m.AppliancesComponent),
      },
      {
        path: 'history',
        loadComponent: () => import('./pages/history/history.component').then((m) => m.HistoryComponent),
      },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];
