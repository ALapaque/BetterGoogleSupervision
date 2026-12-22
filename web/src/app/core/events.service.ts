import { Injectable, inject } from '@angular/core';
import { Firestore, collection, doc, onSnapshot, orderBy, query, where, limit, QueryConstraint, Timestamp } from '@angular/fire/firestore';
import { Storage, ref, getDownloadURL } from '@angular/fire/storage';
import { Observable } from 'rxjs';

export type EventKind = 'person' | 'motion' | 'sound' | 'chime';

export interface CamEvent {
  id: string;
  deviceId: string;
  types: EventKind[];
  startedAt: Timestamp;
  updatedAt?: Timestamp;
  endedAt?: Timestamp;
  state: 'STARTED' | 'UPDATED' | 'ENDED';
  mediaPath: string | null;
  mediaKind: 'image' | 'clip' | null;
}

export const KIND_LABELS: Record<EventKind, string> = {
  chime: 'Sonnette',
  person: 'Personne',
  motion: 'Mouvement',
  sound: 'Son',
};
export const KIND_ORDER: EventKind[] = ['chime', 'person', 'motion', 'sound'];
/** Trait SDM → type d'événement. */
export const TRAIT_KIND: Record<string, EventKind> = {
  DoorbellChime: 'chime',
  CameraPerson: 'person',
  CameraMotion: 'motion',
  CameraSound: 'sound',
};

/**
 * Types à montrer pour un événement, dans l'ordre d'affichage, ou `null` s'il est masqué.
 * Un événement qui regroupe plusieurs types reste visible tant que l'un d'eux est affiché.
 */
export function shownKinds(types: EventKind[], hidden: EventKind[] = [], only: EventKind | null = null): EventKind[] | null {
  // Type pas encore connu (l'aperçu vidéo arrive parfois en premier) : on attend si la caméra est filtrée.
  if (!types.length) return hidden.length || only ? null : [];
  const shown = KIND_ORDER.filter((k) => types.includes(k) && !hidden.includes(k));
  return shown.length && (!only || shown.includes(only)) ? shown : null;
}

@Injectable({ providedIn: 'root' })
export class EventsService {
  private db = inject(Firestore);
  private storage = inject(Storage);
  private urls = new Map<string, Promise<string>>();

  /** Flux temps réel (servi d'abord par le cache IndexedDB). */
  watch(filter: { deviceId?: string; kind?: EventKind; max?: number }): Observable<CamEvent[]> {
    const c: QueryConstraint[] = [];
    if (filter.deviceId) c.push(where('deviceId', '==', filter.deviceId));
    if (filter.kind) c.push(where('types', 'array-contains', filter.kind));
    c.push(orderBy('startedAt', 'desc'), limit(filter.max ?? 300));
    return new Observable((sub) =>
      onSnapshot(
        query(collection(this.db, 'events'), ...c),
        (snap) => sub.next(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CamEvent, 'id'>) }))),
        (e) => sub.error(e),
      ),
    );
  }

  watchOne(id: string): Observable<CamEvent | null> {
    return new Observable((sub) =>
      onSnapshot(
        doc(this.db, 'events', id),
        (d) => sub.next(d.exists() ? ({ id: d.id, ...(d.data() as Omit<CamEvent, 'id'>) }) : null),
        (e) => sub.error(e),
      ),
    );
  }

  /** URL de téléchargement d'un média (mise en cache mémoire). */
  mediaUrl(path: string): Promise<string> {
    let p = this.urls.get(path);
    if (!p) {
      p = getDownloadURL(ref(this.storage, path));
      this.urls.set(path, p);
    }
    return p;
  }
}

export function formatWhen(ts: Timestamp | undefined): string {
  if (!ts) return '';
  const d = ts.toDate();
  const today = new Date();
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  const time = d.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === today.toDateString()) return time;
  if (d.toDateString() === y.toDateString()) return `hier ${time}`;
  return `${d.toLocaleDateString('fr-BE', { day: 'numeric', month: 'short' })} ${time}`;
}

export function dayKey(ts: Timestamp): string {
  return ts.toDate().toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' });
}
