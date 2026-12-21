import { Injectable, signal } from '@angular/core';

export interface Thumb {
  url: string;
  at: number;
}

const KEY = 'vigie.thumb.';

/** Dernière image vue en live, par caméra, gardée en local (l'API Nest n'offre pas de snapshot à la demande). */
@Injectable({ providedIn: 'root' })
export class ThumbsService {
  readonly thumbs = signal<Record<string, Thumb>>(this.load());

  private load(): Record<string, Thumb> {
    const out: Record<string, Thumb> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (!k.startsWith(KEY)) continue;
      try {
        out[k.slice(KEY.length)] = JSON.parse(localStorage.getItem(k)!);
      } catch {
        /* ignore */
      }
    }
    return out;
  }

  capture(deviceId: string, video: HTMLVideoElement | undefined): void {
    if (!video || video.readyState < 2 || !video.videoWidth) return;
    const w = Math.min(640, video.videoWidth);
    const h = Math.round((w / video.videoWidth) * video.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(video, 0, 0, w, h);
    const thumb = { url: canvas.toDataURL('image/jpeg', 0.72), at: Date.now() };
    try {
      localStorage.setItem(KEY + deviceId, JSON.stringify(thumb));
    } catch {
      /* quota plein : on garde au moins en mémoire */
    }
    this.thumbs.update((t) => ({ ...t, [deviceId]: thumb }));
  }
}

export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return 'à l’instant';
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} j`;
}
