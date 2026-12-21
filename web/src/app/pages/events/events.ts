import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { switchMap } from 'rxjs';
import { DevicesService } from '../../core/devices.service';
import { CamEvent, EventKind, EventsService, KIND_LABELS, KIND_ORDER, dayKey, formatWhen } from '../../core/events.service';
import { EventMedia } from '../../shared/event-media';

type Row = { kind: 'day'; label: string; key: string } | { kind: 'event'; ev: CamEvent; key: string };

@Component({
  selector: 'app-events',
  imports: [RouterLink, ScrollingModule, EventMedia],
  templateUrl: './events.html',
  styleUrl: './events.scss',
})
export class Events {
  protected devices = inject(DevicesService);
  private events = inject(EventsService);

  protected labels = KIND_LABELS;
  protected kinds = KIND_ORDER;
  protected deviceFilter = signal<string | null>(null);
  protected kindFilter = signal<EventKind | null>(null);
  protected formatWhen = formatWhen;

  private filter = computed(() => ({ deviceId: this.deviceFilter() ?? undefined, kind: this.kindFilter() ?? undefined }));
  private list = toSignal(toObservable(this.filter).pipe(switchMap((f) => this.events.watch(f))));
  protected loading = computed(() => this.list() === undefined);

  /** Liste aplatie avec séparateurs de jour, pour le scroll virtuel. */
  protected rows = computed<Row[]>(() => {
    const out: Row[] = [];
    let day = '';
    for (const ev of this.list() ?? []) {
      if (!ev.startedAt) continue;
      const d = dayKey(ev.startedAt);
      if (d !== day) {
        day = d;
        out.push({ kind: 'day', label: d, key: 'd' + d });
      }
      out.push({ kind: 'event', ev, key: ev.id });
    }
    return out;
  });

  protected deviceName(id: string): string {
    return this.devices.byId(id)?.name ?? 'Caméra';
  }

  protected sortedKinds(types: EventKind[]): EventKind[] {
    return KIND_ORDER.filter((k) => types.includes(k));
  }

  protected trackRow = (_: number, r: Row) => r.key;
}
