import { Component, ElementRef, OnDestroy, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Device, typeLabel } from '../../../core/devices.service';
import { LiveSession } from '../../../core/live-session';
import { LiveStreamsService } from '../../../core/live-streams.service';
import { ThumbsService, ago } from '../../../core/thumbs.service';

@Component({
  selector: 'app-cam-tile',
  imports: [RouterLink],
  templateUrl: './cam-tile.html',
  styleUrl: './cam-tile.scss',
  host: { '[style.--i]': 'index()' },
})
export class CamTile implements OnDestroy {
  readonly device = input.required<Device>();
  readonly index = input(0);
  readonly live = input(false);
  readonly now = input(Date.now());

  private streams = inject(LiveStreamsService);
  private thumbs = inject(ThumbsService);
  private video = viewChild<ElementRef<HTMLVideoElement>>('video');

  protected typeLabel = typeLabel;
  protected session = signal<LiveSession | null>(null);
  protected canLive = computed(() => this.device().protocols.includes('WEB_RTC'));
  protected thumb = computed(() => this.thumbs.thumbs()[this.device().id]);
  protected thumbAgo = computed(() => (this.thumb() ? ago(this.thumb()!.at, this.now()) : ''));
  protected streaming = computed(() => this.session()?.status() === 'live' || this.session()?.status() === 'renewing');

  private snapTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    effect(() => {
      const want = this.live() && this.canLive();
      untracked(() => (want ? this.startLive() : this.stopLive()));
    });
    effect(() => {
      const el = this.video()?.nativeElement;
      const stream = this.session()?.stream();
      if (el && stream && el.srcObject !== stream) {
        // Mosaïque toujours muette : propriété forcée (l'attribut seul n'est pas fiable, surtout sur Safari).
        el.muted = true;
        el.defaultMuted = true;
        el.volume = 0;
        el.srcObject = stream;
        void el.play().catch(() => {});
      }
    });
  }

  protected pad(n: number): string {
    return String(n).padStart(2, '0');
  }

  private startLive(): void {
    if (this.session()) return;
    const d = this.device();
    this.session.set(this.streams.acquire(d.id, d.canExtend));
    // Vignette rafraîchie toutes les 20 s tant que la mosaïque tourne.
    this.snapTimer = setInterval(() => this.snap(), 20_000);
    setTimeout(() => this.snap(), 2500);
  }

  private stopLive(): void {
    const s = this.session();
    if (!s) return;
    this.snap();
    if (this.snapTimer) clearInterval(this.snapTimer);
    this.snapTimer = null;
    this.session.set(null);
    this.streams.release(s.deviceId);
  }

  private snap(): void {
    if (this.streaming()) this.thumbs.capture(this.device().id, this.video()?.nativeElement);
  }

  ngOnDestroy(): void {
    this.stopLive();
  }
}
