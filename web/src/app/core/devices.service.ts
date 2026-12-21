import { Injectable, inject, signal } from '@angular/core';
import { Firestore, collection, onSnapshot, orderBy, query } from '@angular/fire/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';

export interface Device {
  id: string;
  name: string;
  room: string | null;
  type: string;
  protocols: string[];
  audioCodecs: string[];
  traits: string[];
  canExtend: boolean;
  media: 'clip' | 'image' | null;
  events: string[];
}

const TYPE_LABELS: Record<string, string> = {
  DOORBELL: 'Sonnette',
  CAMERA: 'Caméra',
  DISPLAY: 'Écran',
};
export const typeLabel = (t: string) => TYPE_LABELS[t] ?? t.toLowerCase();

@Injectable({ providedIn: 'root' })
export class DevicesService {
  private db = inject(Firestore);
  private functions = inject(Functions);

  readonly devices = signal<Device[]>([]);
  readonly loaded = signal(false);
  readonly fromCache = signal(true);
  readonly syncing = signal(false);
  readonly syncError = signal<string | null>(null);

  constructor() {
    onSnapshot(
      query(collection(this.db, 'devices'), orderBy('name')),
      { includeMetadataChanges: true },
      (snap) => {
        this.devices.set(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Device, 'id'>) })));
        this.fromCache.set(snap.metadata.fromCache);
        this.loaded.set(true);
        // Premier lancement : rien en base, on synchronise automatiquement.
        if (!snap.metadata.fromCache && snap.empty && !this.syncing()) void this.sync();
      },
      (e) => this.syncError.set(e.message),
    );
  }

  byId(id: string): Device | undefined {
    return this.devices().find((d) => d.id === id);
  }

  async sync(): Promise<void> {
    this.syncing.set(true);
    this.syncError.set(null);
    try {
      await httpsCallable(this.functions, 'syncDevices')();
    } catch (e) {
      this.syncError.set((e as Error).message);
    } finally {
      this.syncing.set(false);
    }
  }
}
