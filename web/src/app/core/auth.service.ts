import { Injectable, inject, signal, computed } from '@angular/core';
import { Auth, GoogleAuthProvider, User, getRedirectResult, onIdTokenChanged, signInWithPopup, signInWithRedirect, signOut } from '@angular/fire/auth';
import { Functions, httpsCallable } from '@angular/fire/functions';

export type AuthState = 'loading' | 'signed-out' | 'denied' | 'owner';

/** iOS en mode « écran d'accueil » : les popups sont peu fiables, on passe par une redirection. */
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

@Injectable({ providedIn: 'root' })
export class AuthService {
  private auth = inject(Auth);
  private functions = inject(Functions);

  readonly user = signal<User | null>(null);
  readonly state = signal<AuthState>('loading');
  readonly error = signal<string | null>(null);
  readonly isOwner = computed(() => this.state() === 'owner');

  private ready: Promise<void>;

  constructor() {
    getRedirectResult(this.auth).catch((e) => this.error.set(e.message));
    this.ready = new Promise((resolve) => {
      onIdTokenChanged(this.auth, async (u) => {
        this.user.set(u);
        if (!u) this.state.set('signed-out');
        else await this.resolveOwner(u);
        resolve();
      });
    });
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  private async resolveOwner(u: User): Promise<void> {
    const token = await u.getIdTokenResult();
    if (token.claims['owner'] === true) return this.state.set('owner');
    try {
      await httpsCallable(this.functions, 'claimOwner')();
      await u.getIdToken(true); // relance onIdTokenChanged avec le claim
    } catch {
      this.state.set('denied');
    }
  }

  async signIn(): Promise<void> {
    this.error.set(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      if (standalone()) await signInWithRedirect(this.auth, provider);
      else await signInWithPopup(this.auth, provider);
    } catch (e) {
      this.error.set((e as Error).message);
    }
  }

  signOut(): Promise<void> {
    return signOut(this.auth);
  }
}
