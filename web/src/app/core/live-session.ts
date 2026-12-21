import { signal, computed } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';

export type LiveStatus = 'idle' | 'connecting' | 'live' | 'renewing' | 'error' | 'stopped';

interface Session {
  pc: RTCPeerConnection;
  mediaSessionId: string;
  expiresAt: number;
}

/** Renouvelle 40 s avant l'expiration (sessions de 5 min côté Google). */
const RENEW_MARGIN_MS = 40_000;

/**
 * Session WebRTC vers une caméra Nest. Le navigateur fait tout le WebRTC ;
 * les functions ne relaient que la signalisation (le token Google ne quitte jamais le serveur).
 */
export class LiveSession {
  readonly status = signal<LiveStatus>('idle');
  readonly stream = signal<MediaStream | null>(null);
  readonly expiresAt = signal<number | null>(null);
  readonly now = signal(Date.now());
  readonly error = signal<string | null>(null);
  readonly renewals = signal(0);
  readonly remainingMs = computed(() => {
    const e = this.expiresAt();
    return e == null ? null : Math.max(0, e - this.now());
  });

  private current: Session | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private renewing = false;
  private disposed = false;

  constructor(
    private functions: Functions,
    private deviceId: string,
    private canExtend: boolean,
  ) {}

  async start(): Promise<void> {
    this.disposed = false;
    this.status.set('connecting');
    this.error.set(null);
    try {
      this.current = await this.open();
      this.startTicker();
    } catch (e) {
      this.fail(e);
    }
  }

  async stop(): Promise<void> {
    this.disposed = true;
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = null;
    const s = this.current;
    this.current = null;
    this.stream.set(null);
    this.expiresAt.set(null);
    this.status.set('stopped');
    if (s) await this.close(s);
  }

  /** Ouvre une nouvelle connexion ; la vidéo bascule dessus dès que la piste arrive. */
  private async open(): Promise<Session> {
    const pc = new RTCPeerConnection({ bundlePolicy: 'max-bundle' });
    // Ordre exigé par l'API : audio, vidéo, puis canal de données. Audio en recvonly obligatoire.
    pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.createDataChannel('nest');

    const remote = new MediaStream();
    const gotVideo = new Promise<void>((resolve) => {
      pc.ontrack = (ev) => {
        remote.addTrack(ev.track);
        if (ev.track.kind === 'video') resolve();
      };
    });
    pc.onconnectionstatechange = () => {
      if (pc === this.current?.pc && (pc.connectionState === 'failed' || pc.connectionState === 'disconnected')) {
        void this.renew(true);
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    const r = await httpsCallable<
      { deviceId: string; offerSdp: string },
      { answerSdp: string; mediaSessionId: string; expiresAt: string }
    >(this.functions, 'startLive')({ deviceId: this.deviceId, offerSdp: offer.sdp! });
    // L'answerSdp expire au bout de 30 s : on l'applique immédiatement.
    await pc.setRemoteDescription({ type: 'answer', sdp: r.data.answerSdp });

    await Promise.race([
      gotVideo,
      new Promise((_, rej) => setTimeout(() => rej(new Error('Aucune image reçue après 20 s')), 20_000)),
    ]);
    if (this.disposed) {
      pc.close();
      throw new Error('stopped');
    }
    this.stream.set(remote);
    this.expiresAt.set(Date.parse(r.data.expiresAt));
    this.status.set('live');
    return { pc, mediaSessionId: r.data.mediaSessionId, expiresAt: Date.parse(r.data.expiresAt) };
  }

  private startTicker(): void {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = setInterval(() => {
      this.now.set(Date.now());
      const s = this.current;
      if (s && s.expiresAt - Date.now() < RENEW_MARGIN_MS) void this.renew(false);
    }, 1000);
  }

  /** Prolonge (caméras filaires) ou régénère une session sans couper l'image. */
  private async renew(force: boolean): Promise<void> {
    if (this.renewing || this.disposed || !this.current) return;
    this.renewing = true;
    const old = this.current;
    this.status.set('renewing');
    try {
      if (this.canExtend && !force) {
        try {
          const r = await httpsCallable<{ deviceId: string; mediaSessionId: string }, { mediaSessionId: string; expiresAt: string }>(
            this.functions,
            'extendLive',
          )({ deviceId: this.deviceId, mediaSessionId: old.mediaSessionId });
          old.mediaSessionId = r.data.mediaSessionId;
          old.expiresAt = Date.parse(r.data.expiresAt);
          this.expiresAt.set(old.expiresAt);
          this.status.set('live');
          this.renewals.update((n) => n + 1);
          return;
        } catch {
          // Extension refusée : on retombe sur une nouvelle session.
        }
      }
      this.current = await this.open();
      this.renewals.update((n) => n + 1);
      void this.close(old);
    } catch (e) {
      if (!this.disposed) this.fail(e);
    } finally {
      this.renewing = false;
    }
  }

  private async close(s: Session): Promise<void> {
    s.pc.close();
    try {
      await httpsCallable(this.functions, 'stopLive')({ deviceId: this.deviceId, mediaSessionId: s.mediaSessionId });
    } catch {
      /* la session expirera d'elle-même */
    }
  }

  private fail(e: unknown): void {
    if ((e as Error).message === 'stopped') return;
    this.error.set((e as Error).message ?? String(e));
    this.status.set('error');
  }
}
