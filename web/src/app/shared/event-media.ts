import { Component, effect, inject, input, signal } from '@angular/core';
import { EventsService } from '../core/events.service';

/** Média d'un événement (image ou aperçu mp4), URL résolue à la demande. */
@Component({
  selector: 'app-event-media',
  template: `
    @if (url(); as u) {
      @if (kind() === 'clip') {
        <video [src]="u" muted playsinline loop [autoplay]="autoplay()" [controls]="controls()" preload="metadata"></video>
      } @else {
        <img [src]="u" alt="" decoding="async" loading="lazy" />
      }
    } @else {
      <span class="none mono">{{ path() ? '…' : 'pas de média' }}</span>
    }
  `,
  styles: `
    :host { display: block; position: relative; overflow: hidden; background: var(--panel); }
    img, video { width: 100%; height: 100%; object-fit: cover; display: block; }
    .none { position: absolute; inset: 0; display: grid; place-items: center; color: var(--faint); font-size: .55rem; text-align: center; }
  `,
})
export class EventMedia {
  readonly path = input<string | null>(null);
  readonly kind = input<'image' | 'clip' | null>(null);
  readonly autoplay = input(false);
  readonly controls = input(false);
  protected url = signal<string | null>(null);
  private events = inject(EventsService);

  constructor() {
    effect(() => {
      const p = this.path();
      this.url.set(null);
      if (p) this.events.mediaUrl(p).then((u) => this.path() === p && this.url.set(u)).catch(() => {});
    });
  }
}
