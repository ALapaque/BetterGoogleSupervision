import { Component, OnDestroy, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SettingsService } from '../../core/settings.service';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="page"><router-outlet /></div>
    <nav class="tabs mono" aria-label="Navigation">
      <a routerLink="/" routerLinkActive="on" [routerLinkActiveOptions]="{ exact: true }"><i class="ico cams"></i>Caméras</a>
      <a routerLink="/events" routerLinkActive="on"><i class="ico evts"></i>Événements</a>
      <a routerLink="/settings" routerLinkActive="on"><i class="ico sets"></i>Réglages</a>
    </nav>
  `,
  styles: `
    .page { padding-bottom: calc(64px + var(--safe-bottom)); }
    .tabs {
      position: fixed;
      z-index: 50;
      left: 0; right: 0; bottom: 0;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      padding-bottom: var(--safe-bottom);
      background: #0a0b0aee;
      backdrop-filter: blur(10px);
      border-top: 1px solid var(--line);
    }
    a {
      display: grid;
      justify-items: center;
      gap: 6px;
      padding: 11px 0 10px;
      text-decoration: none;
      color: var(--faint);
      transition: color .2s;
      &.on { color: var(--amber); }
      &:hover { color: var(--text); }
      &.on:hover { color: var(--amber); }
    }
    .ico { width: 18px; height: 14px; border: 1.5px solid currentColor; position: relative; }
    .cams::after { content: ''; position: absolute; inset: 3px 5px; border-radius: 50%; border: 1.5px solid currentColor; }
    .evts { border-width: 0 0 0 1.5px; }
    .evts::before, .evts::after { content: ''; position: absolute; left: 3px; right: 0; height: 1.5px; background: currentColor; top: 3px; }
    .evts::after { top: 9px; right: 5px; }
    .sets { border-radius: 50%; width: 14px; }
    .sets::after { content: ''; position: absolute; inset: 3px; border-radius: 50%; background: currentColor; }
  `,
})
export class Shell implements OnDestroy {
  private router = inject(Router);
  private onSwMessage = (e: MessageEvent) => {
    if (e.data?.type === 'vigie-navigate') void this.router.navigateByUrl(new URL(e.data.url).pathname);
  };

  constructor() {
    inject(SettingsService).init();
    navigator.serviceWorker?.addEventListener('message', this.onSwMessage);
  }

  ngOnDestroy(): void {
    navigator.serviceWorker?.removeEventListener('message', this.onSwMessage);
  }
}
