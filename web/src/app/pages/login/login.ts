import { Component, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-login',
  template: `
    <main>
      <p class="mono kicker"><span class="dot blink"></span> poste de surveillance privé</p>
      <h1>Vigie</h1>
      @switch (auth.state()) {
        @case ('denied') {
          <p class="note">Ce compte ({{ auth.user()?.email }}) n'est pas autorisé.</p>
          <button class="btn" (click)="auth.signOut()">Changer de compte</button>
        }
        @case ('loading') {
          <p class="mono note">vérification…</p>
        }
        @default {
          <button class="btn primary" (click)="auth.signIn()">Se connecter avec Google</button>
        }
      }
      @if (auth.error(); as e) {
        <p class="mono err">{{ e }}</p>
      }
    </main>
  `,
  styles: `
    main {
      min-height: 100dvh;
      display: grid;
      align-content: end;
      justify-items: start;
      gap: 1.4rem;
      padding: calc(var(--gutter) + var(--safe-top)) var(--gutter) calc(18vh + var(--safe-bottom));
    }
    .kicker { color: var(--amber); display: flex; gap: .7em; align-items: center; animation: rise .6s both; }
    h1 {
      margin: 0;
      font-size: clamp(5.5rem, 26vw, 19rem);
      line-height: .78;
      font-variation-settings: 'wdth' 62;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: -.02em;
      animation: rise .7s .08s both;
    }
    .note { color: var(--muted); margin: 0; }
    .err { color: var(--rec); max-width: 60ch; text-transform: none; }
    button { animation: rise .7s .16s both; }
  `,
})
export class Login {
  protected auth = inject(AuthService);
  private router = inject(Router);

  constructor() {
    effect(() => {
      if (this.auth.isOwner()) void this.router.navigateByUrl('/');
    });
  }
}
