import { Component, ElementRef, OnDestroy, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DevicesService, typeLabel } from '../../core/devices.service';
import { LiveSession } from '../../core/live-session';
import { LiveStreamsService } from '../../core/live-streams.service';
import { ThumbsService } from '../../core/thumbs.service';

const SESSION_MS = 5 * 60_000;

@Component({
  selector: 'app-live',
  imports: [RouterLink],
  templateUrl: './live.html',
  styleUrl: './live.scss',
})
export class Live implements OnDestroy {
  readonly id = input.required<string>();

  private streams = inject(LiveStreamsService);
  private thumbs = inject(ThumbsService);
  private snapTimer = setInterval(() => this.snap(), 20_000);
  private devices = inject(DevicesService);
  private video = viewChild<ElementRef<HTMLVideoElement>>('video');
  private stage = viewChild<ElementRef<HTMLElement>>('stage');

  protected device = computed(() => this.devices.byId(this.id()));
  protected typeLabel = typeLabel;
  protected session = signal<LiveSession | null>(null);
  protected muted = signal(true);
  protected devicesLoaded = this.devices.loaded;

  protected remaining = computed(() => this.session()?.remainingMs() ?? null);
  protected progress = computed(() => {
    const r = this.remaining();
    return r == null ? 0 : Math.min(1, r / SESSION_MS);
  });
  protected countdown = computed(() => {
    const r = this.remaining();
    if (r == null) return '--:--';
    const s = Math.ceil(r / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });

  private onVisibility = () => {
    const s = this.session();
    if (!s) return;
    if (document.hidden) this.streams.release(s.deviceId);
    else this.streams.acquire(s.deviceId, this.device()?.canExtend ?? false);
  };

  constructor() {
    // Démarre dès que l'appareil est connu (souvent immédiat grâce au cache Firestore).
    effect(() => {
      const d = this.device();
      if (!d || untracked(this.session)) return;
      this.session.set(this.streams.acquire(d.id, d.canExtend));
    });
    effect(() => {
      const el = this.video()?.nativeElement;
      const stream = this.session()?.stream();
      if (el && stream && el.srcObject !== stream) {
        el.srcObject = stream;
        void el.play().catch(() => {});
        setTimeout(() => this.snap(), 2500);
      }
    });
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  private snap(): void {
    const st = this.session()?.status();
    const d = this.device();
    if (d && (st === 'live' || st === 'renewing')) this.thumbs.capture(d.id, this.video()?.nativeElement);
  }

  protected retry(): void {
    void this.session()?.start();
  }

  protected toggleMute(): void {
    this.muted.update((m) => !m);
  }

  protected fullscreen(): void {
    const v = this.video()?.nativeElement as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | undefined;
    const st = this.stage()?.nativeElement;
    if (st?.requestFullscreen) void st.requestFullscreen().catch(() => v?.webkitEnterFullscreen?.());
    else v?.webkitEnterFullscreen?.(); // iOS
  }

  ngOnDestroy(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
    clearInterval(this.snapTimer);
    this.snap();
    const s = this.session();
    if (s && !document.hidden) this.streams.release(s.deviceId);
  }
}
