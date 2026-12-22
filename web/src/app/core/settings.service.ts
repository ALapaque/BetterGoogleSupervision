import { Injectable, inject, signal } from '@angular/core';
import { Firestore, doc, getDocFromServer, onSnapshot, setDoc, deleteDoc, serverTimestamp } from '@angular/fire/firestore';
import { Messaging, getToken, deleteToken, isSupported } from '@angular/fire/messaging';
import { AuthService } from './auth.service';
import type { EventKind } from './events.service';

export interface QuietRange {
  start: string;
  end: string;
}
export interface NotifSettings {
  rules: Record<string, EventKind[]>;
  quietHours: QuietRange[];
  enabled: boolean;
}

const TOKEN_KEY = 'vigie.fcmToken';
export type PushState = 'unsupported' | 'needs-install' | 'default' | 'denied' | 'enabled' | 'working';

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private db = inject(Firestore);
  private messaging = inject(Messaging);
  private auth = inject(AuthService);

  readonly settings = signal<NotifSettings>({ rules: {}, quietHours: [], enabled: true });
  readonly loaded = signal(false);
  readonly push = signal<PushState>('default');
  readonly pushError = signal<string | null>(null);

  private unsub: (() => void) | null = null;

  /** Démarre l'écoute des réglages du compte connecté. */
  init(): void {
    const uid = this.auth.user()?.uid;
    if (!uid || this.unsub) return;
    this.unsub = onSnapshot(doc(this.db, 'settings', uid), (d) => {
      const v = d.data() as Partial<NotifSettings> | undefined;
      this.settings.set({ rules: v?.rules ?? {}, quietHours: v?.quietHours ?? [], enabled: v?.enabled ?? true });
      this.loaded.set(true);
    });
    void this.refreshPushState();
  }

  async save(patch: Partial<NotifSettings>): Promise<void> {
    const uid = this.auth.user()!.uid;
    this.settings.update((s) => ({ ...s, ...patch }));
    await setDoc(doc(this.db, 'settings', uid), { ...this.settings(), updatedAt: serverTimestamp() });
  }

  toggleKind(deviceId: string, kind: EventKind): Promise<void> {
    const rules = { ...this.settings().rules };
    const cur = new Set(rules[deviceId] ?? []);
    if (cur.has(kind)) cur.delete(kind);
    else cur.add(kind);
    rules[deviceId] = [...cur];
    return this.save({ rules });
  }

  async refreshPushState(): Promise<void> {
    if (isIos() && !isStandalone()) return this.push.set('needs-install');
    if (!('Notification' in window) || !(await isSupported())) return this.push.set('unsupported');
    if (Notification.permission === 'denied') return this.push.set('denied');
    if (Notification.permission === 'granted' && localStorage.getItem(TOKEN_KEY)) {
      this.push.set('enabled');
      try {
        await this.registerToken(); // rafraîchit le jeton (il peut tourner)
      } catch (e) {
        if (!navigator.onLine) return; // hors ligne : on ne sait rien de plus, on retentera au prochain lancement
        this.pushError.set(`Notifications à réactiver : ${(e as Error).message}`);
        this.push.set('default');
      }
      return;
    }
    this.push.set('default');
  }

  /** À appeler depuis un tap (exigence iOS). */
  async enablePush(): Promise<void> {
    this.pushError.set(null);
    this.push.set('working');
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        this.push.set(perm === 'denied' ? 'denied' : 'default');
        return;
      }
      await this.registerToken();
      this.push.set('enabled');
    } catch (e) {
      this.pushError.set((e as Error).message);
      this.push.set('default');
    }
  }

  async disablePush(): Promise<void> {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) {
      await deleteDoc(doc(this.db, 'fcmTokens', token)).catch(() => {});
      await deleteToken(this.messaging).catch(() => {});
      localStorage.removeItem(TOKEN_KEY);
    }
    this.push.set('default');
  }

  private async registerToken(): Promise<void> {
    const registration = await navigator.serviceWorker.ready;
    const prev = localStorage.getItem(TOKEN_KEY);
    // Jeton supprimé par le serveur (mort côté FCM) : sans ça, getToken() rendrait le même jeton depuis son cache.
    if (prev && (await this.isRevoked(prev))) await deleteToken(this.messaging);
    const token = await getToken(this.messaging, { serviceWorkerRegistration: registration });
    if (prev && prev !== token) await deleteDoc(doc(this.db, 'fcmTokens', prev)).catch(() => {});
    await setDoc(doc(this.db, 'fcmTokens', token), {
      uid: this.auth.user()!.uid,
      createdAt: serverTimestamp(),
      userAgent: navigator.userAgent.slice(0, 200),
    });
    localStorage.setItem(TOKEN_KEY, token);
  }

  /** Vrai si le serveur a retiré ce jeton. Les règles refusent la lecture d'un document absent (`permission-denied`). */
  private async isRevoked(token: string): Promise<boolean> {
    try {
      return !(await getDocFromServer(doc(this.db, 'fcmTokens', token))).exists();
    } catch (e) {
      return (e as { code?: string }).code === 'permission-denied';
    }
  }
}
