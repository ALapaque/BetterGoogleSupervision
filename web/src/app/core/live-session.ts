import { signal, computed } from '@angular/core';
import type { Command } from './live-streams.service';

export type LiveStatus = 'idle' | 'connecting' | 'live' | 'renewing' | 'waiting' | 'error' | 'stopped';
type Call = <T>(cmd: Command, data: object) => Promise<T>;

interface Session {
  pc: RTCPeerConnection;
  mediaSessionId: string;
  expiresAt: number;
}

/** Renouvelle 40 s avant l'expiration (sessions de 5 min côté Google). */
const RENEW_MARGIN_MS = 40_000;
const MAX_RETRIES = 4;

const isQuota = (e: unknown) => (e as { code?: string })?.code === 'functions/resource-exhausted';

/**
 * Session WebRTC vers une caméra Nest. Le navigateur fait tout le WebRTC ;
 * les functions ne relaient que la signalisation (le token Google ne quitte jamais le serveur).
 */
export class LiveSession {
  readonly status = signal<LiveStatus>('idle');
  readonly stream = signal<MediaStream | null>(null);
  readonly expiresAt = signal<number | null>(null);
  readonly retryAt = signal<number | null>(null);
  readonly now = signal(Date.now());
  readonly error = signal<string | null>(null);
  readonly renewals = signal(0);
  readonly remainingMs = computed(() => {
    const e = this.expiresAt();
    return e == null ? null : Math.max(0, e - this.now());
  });
  readonly retryInS = computed(() => {
    const r = this.retryAt();
    return r == null ? null : Math.max(0, Math.ceil((r - this.now()) / 1000));
  });

  private current: Session | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  private renewing = false;
  private disposed = false;
  private starting = false;
  private renewNotBefore = 0;

  constructor(
    private call: Call,
    readonly deviceId: string,
    private canExtend: boolean,
  ) {}

  async start(): Promise<void> {
    if (this.starting) return;
    this.starting = true;
    this.disposed = false;
    this.error.set(null);
    this.startTicker();
    try {
      for (let attempt = 0; ; attempt++) {
        this.status.set('connecting');
        try {
          this.current = await this.open();
          return;
        } catch (e) {
          if (this.disposed) return;
          if (!isQuota(e) || attempt >= MAX_RETRIES) throw e;
          await this.waitQuota(attempt);
        }
      }
    } catch (e) {
      this.fail(e);
    } finally {
      this.starting = false;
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
    this.retryAt.set(null);
    this.status.set('stopped');
    if (s) {
      s.pc.close();
      // Courtoisie envers la caméra ; si le quota est plein, la session expirera seule.
      this.call('stopLive', { deviceId: this.deviceId, mediaSessionId: s.mediaSessionId }).catch(() => {});
    }
  }

  private async waitQuota(attempt: number): Promise<void> {
    const delay = 20_000 * (attempt + 1);
    this.retryAt.set(Date.now() + delay);
    this.status.set('waiting');
    await new Promise((r) => setTimeout(r, delay));
    this.retryAt.set(null);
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
      if (pc === this.current?.pc && pc.connectionState === 'failed') void this.renew(true);
    };

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const r = await this.call<{ answerSdp: string; mediaSessionId: string; expiresAt: string }>('startLive', {
        deviceId: this.deviceId,
        offerSdp: offer.sdp!,
      });
      // L'answerSdp expire au bout de 30 s : on l'applique immédiatement.
      await pc.setRemoteDescription({ type: 'answer', sdp: r.answerSdp });
      await Promise.race([
        gotVideo,
        new Promise((_, rej) => setTimeout(() => rej(new Error('Aucune image reçue après 20 s')), 20_000)),
      ]);
      if (this.disposed) throw new Error('stopped');
      this.stream.set(remote);
      this.expiresAt.set(Date.parse(r.expiresAt));
      this.status.set('live');
      return { pc, mediaSessionId: r.mediaSessionId, expiresAt: Date.parse(r.expiresAt) };
    } catch (e) {
      pc.close();
      throw e;
    }
  }

  private startTicker(): void {
    if (this.ticker) clearInterval(this.ticker);
    this.ticker = setInterval(() => {
      this.now.set(Date.now());
      const s = this.current;
      if (s && s.expiresAt - Date.now() < RENEW_MARGIN_MS && Date.now() >= this.renewNotBefore) void this.renew(false);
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
          const r = await this.call<{ mediaSessionId: string; expiresAt: string }>('extendLive', {
            deviceId: this.deviceId,
            mediaSessionId: old.mediaSessionId,
          });
          old.mediaSessionId = r.mediaSessionId;
          old.expiresAt = Date.parse(r.expiresAt);
          this.expiresAt.set(old.expiresAt);
          this.status.set('live');
          this.renewals.update((n) => n + 1);
          return;
        } catch (e) {
          // Quota plein : on réessaiera au prochain tick tant que la session n'a pas expiré.
          if (isQuota(e) && old.expiresAt > Date.now() + 15_000) {
            this.renewNotBefore = Date.now() + 10_000;
            this.status.set('live');
            return;
          }
        }
      }
      this.current = await this.open();
      this.renewals.update((n) => n + 1);
      // L'ancienne session n'est pas stoppée explicitement : elle expire seule, ce qui économise le quota.
      old.pc.close();
    } catch (e) {
      if (!this.disposed) this.fail(e);
    } finally {
      this.renewing = false;
    }
  }

  private fail(e: unknown): void {
    if ((e as Error).message === 'stopped') return;
    this.error.set(isQuota(e) ? 'Limite de commandes Google atteinte, réessaie dans une minute.' : ((e as Error).message ?? String(e)));
    this.status.set('error');
  }
}
