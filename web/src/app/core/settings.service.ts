import { Injectable, inject, signal } from '@angular/core';
import { Firestore, doc, onSnapshot, setDoc, deleteDoc, serverTimestamp } from '@angular/fire/firestore';
import { Messaging, getToken, deleteToken, isSupported } from '@angular/fire/messaging';
import { AuthService } from './auth.service';
import type { EventKind } from './events.service';

export interface QuietRange {
  start: string;
  end: string;
}
export interface NotifSettings {
  /** Types notifiés par caméra. Caméra absente = aucune notification. */
  rules: Record<string, EventKind[]>;
  /** Types masqués de l'historique, par caméra. Caméra absente = tout est affiché. */
  hidden: Record<string, EventKind[]>;
  quietHours: QuietRange[];
  enabled: boolean;
}

function toggled(map: Record<string, EventKind[]>, deviceId: string, kind: EventKind): Record<string, EventKind[]> {
  const cur = new Set(map[deviceId] ?? []);
  if (!cur.delete(kind)) cur.add(kind);
  return { ...map, [deviceId]: [...cur] };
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

  readonly settings = signal<NotifSettings>({ rules: {}, hidden: {}, quietHours: [], enabled: true });
  readonly loaded = signal(false);
  readonly push = signal<PushState>('default');
  readonly pushError = signal<string | null>(null);

  private unsub: (() => void) | null = null;

  /** Démarre l'écoute des réglages du compte connecté. */
  init(): void {
    const uid = this.auth.user()?.uid;
    if (!uid || this.unsub) return;
    this.unsub = onSnapshot(
      doc(this.db, 'settings', uid),
      (d) => {
        const v = d.data() as Partial<NotifSettings> | undefined;
        this.settings.set({
          rules: v?.rules ?? {},
          hidden: v?.hidden ?? {},
          quietHours: v?.quietHours ?? [],
          enabled: v?.enabled ?? true,
        });
        this.loaded.set(true);
      },
      // Réglages illisibles : l'historique s'affiche quand même, sans filtre.
      () => this.loaded.set(true),
    );
    void this.refreshPushState();
  }

  async save(patch: Partial<NotifSettings>): Promise<void> {
    const uid = this.auth.user()!.uid;
    this.settings.update((s) => ({ ...s, ...patch }));
    await setDoc(doc(this.db, 'settings', uid), { ...patch, updatedAt: serverTimestamp() }, { merge: true });
  }

  /** Active ou coupe la notification d'un type pour une caméra. */
  toggleKind(deviceId: string, kind: EventKind): Promise<void> {
    return this.save({ rules: toggled(this.settings().rules, deviceId, kind) });
  }

  /** Affiche ou masque un type dans l'historique pour une caméra. */
  toggleHidden(deviceId: string, kind: EventKind): Promise<void> {
    return this.save({ hidden: toggled(this.settings().hidden, deviceId, kind) });
  }

  async refreshPushState(): Promise<void> {
    if (isIos() && !isStandalone()) return this.push.set('needs-install');
    if (!('Notification' in window) || !(await isSupported())) return this.push.set('unsupported');
    if (Notification.permission === 'denied') return this.push.set('denied');
    if (Notification.permission === 'granted' && localStorage.getItem(TOKEN_KEY)) {
      this.push.set('enabled');
      void this.registerToken(); // rafraîchit le jeton (il peut tourner)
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
    const token = await getToken(this.messaging, { serviceWorkerRegistration: registration });
    const prev = localStorage.getItem(TOKEN_KEY);
    if (prev && prev !== token) await deleteDoc(doc(this.db, 'fcmTokens', prev)).catch(() => {});
    await setDoc(doc(this.db, 'fcmTokens', token), {
      uid: this.auth.user()!.uid,
      createdAt: serverTimestamp(),
      userAgent: navigator.userAgent.slice(0, 200),
    });
    localStorage.setItem(TOKEN_KEY, token);
  }
}
