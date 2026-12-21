import { Injectable, inject } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { LiveSession } from './live-session';

/**
 * Google limite executeCommand à 10/min par utilisateur (5/min par appareil).
 * On garde une marge : 8 commandes sur une fenêtre glissante de 60 s, les suivantes attendent leur tour.
 */
const MAX_PER_MIN = 8;
/** Un flux relâché reste ouvert 45 s : passer de la mosaïque au plein écran (ou changer d'app) ne coûte rien. */
const RELEASE_GRACE_MS = 45_000;

export type Command = 'startLive' | 'extendLive' | 'stopLive';

@Injectable({ providedIn: 'root' })
export class LiveStreamsService {
  private functions = inject(Functions);
  private sent: number[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private entries = new Map<string, { session: LiveSession; refs: number; timer: ReturnType<typeof setTimeout> | null }>();

  /** Récupère (ou ouvre) le flux partagé d'une caméra. */
  acquire(deviceId: string, canExtend: boolean): LiveSession {
    let e = this.entries.get(deviceId);
    if (!e) {
      e = { session: new LiveSession((cmd, data) => this.call(cmd, data), deviceId, canExtend), refs: 0, timer: null };
      this.entries.set(deviceId, e);
    }
    if (e.timer) clearTimeout(e.timer);
    e.timer = null;
    e.refs++;
    const st = e.session.status();
    if (st === 'idle' || st === 'stopped' || st === 'error') void e.session.start();
    return e.session;
  }

  release(deviceId: string): void {
    const e = this.entries.get(deviceId);
    if (!e) return;
    e.refs = Math.max(0, e.refs - 1);
    if (e.refs > 0 || e.timer) return;
    e.timer = setTimeout(() => {
      if (e.refs > 0) return;
      this.entries.delete(deviceId);
      void e.session.stop();
    }, RELEASE_GRACE_MS);
  }

  /** Appel de callable soumis au quota local, sérialisé. */
  call<T>(cmd: Command, data: object): Promise<T> {
    const run = async () => {
      const now = Date.now();
      this.sent = this.sent.filter((t) => now - t < 60_000);
      if (this.sent.length >= MAX_PER_MIN) {
        await new Promise((r) => setTimeout(r, 60_000 - (now - this.sent[0]) + 250));
      }
      this.sent.push(Date.now());
      return (await httpsCallable<object, T>(this.functions, cmd)(data)).data;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }
}
