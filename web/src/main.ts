// Après un déploiement, un onglet ouvert peut réclamer d'anciens chunks : on recharge une fois.
const reloadOnStaleChunk = (msg: string) => {
  if (/dynamically imported module|Importing a module script failed|MIME type/i.test(msg) && !sessionStorage.getItem('vigie.reloaded')) {
    sessionStorage.setItem('vigie.reloaded', '1');
    location.reload();
  }
};
addEventListener('unhandledrejection', (e) => reloadOnStaleChunk(String(e.reason?.message ?? e.reason)));
addEventListener('load', () => setTimeout(() => sessionStorage.removeItem('vigie.reloaded'), 10_000));

import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
