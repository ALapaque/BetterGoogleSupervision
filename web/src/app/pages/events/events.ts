import { Component, computed, effect, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { map, switchMap } from 'rxjs';
import { DevicesService } from '../../core/devices.service';
import { CamEvent, EventKind, EventsService, KIND_LABELS, KIND_ORDER, dayKey, formatWhen, shownKinds } from '../../core/events.service';
import { SettingsService } from '../../core/settings.service';
import { EventMedia } from '../../shared/event-media';

type Row = { kind: 'day'; label: string; key: string } | { kind: 'event'; ev: CamEvent; types: EventKind[]; key: string };

/** Fenêtre lue dans Firestore, élargie une fois si les types masqués ne laissent presque rien à l'écran. */
const WINDOW = 300;
const WIDE_WINDOW = 1200;
const ENOUGH = 40;

@Component({
  selector: 'app-events',
  imports: [RouterLink, ScrollingModule, EventMedia],
  templateUrl: './events.html',
  styleUrl: './events.scss',
})
export class Events {
  protected devices = inject(DevicesService);
  private events = inject(EventsService);
  private settings = inject(SettingsService);

  protected labels = KIND_LABELS;
  protected kinds = KIND_ORDER;
  protected deviceFilter = signal<string | null>(null);
  protected kindFilter = signal<EventKind | null>(null);
  protected formatWhen = formatWhen;

  private wide = signal(false);
  private filter = computed(() => ({
    deviceId: this.deviceFilter() ?? undefined,
    kind: this.kindFilter() ?? undefined,
    max: this.wide() ? WIDE_WINDOW : WINDOW,
  }));
  private result = toSignal(
    toObservable(this.filter).pipe(switchMap((f) => this.events.watch(f).pipe(map((list) => ({ list, filter: f }))))),
  );

  /** Événements à afficher, sans les types masqués dans les réglages. */
  private shown = computed(() => {
    const { hidden } = this.settings.settings();
    return (this.result()?.list ?? []).flatMap((ev) => {
      const types = ev.startedAt && shownKinds(ev.types, hidden[ev.deviceId], this.kindFilter());
      return types ? [{ ev, types }] : [];
    });
  });
  /** La fenêtre courte est pleine mais presque tout y est masqué : il faut remonter plus loin. */
  private tooShort = computed(() => {
    const r = this.result();
    return !!r && this.settings.loaded() && !this.wide() && r.list.length >= WINDOW && this.shown().length < ENOUGH;
  });
  protected loading = computed(
    () => !this.settings.loaded() || this.tooShort() || this.result()?.filter !== this.filter(),
  );

  /** Nombre de réglages « masqué » qui touchent la vue en cours. */
  protected hiddenCount = computed(() => {
    const { hidden } = this.settings.settings();
    const only = this.deviceFilter();
    return this.devices
      .devices()
      .filter((d) => !only || d.id === only)
      .reduce((n, d) => n + (hidden[d.id]?.length ?? 0), 0);
  });

  constructor() {
    effect(() => {
      if (this.tooShort()) this.wide.set(true);
    });
  }

  /** Liste aplatie avec séparateurs de jour, pour le scroll virtuel. */
  protected rows = computed<Row[]>(() => {
    const out: Row[] = [];
    if (!this.settings.loaded()) return out; // évite de montrer un instant ce qui est masqué
    let day = '';
    for (const { ev, types } of this.shown()) {
      const d = dayKey(ev.startedAt);
      if (d !== day) {
        day = d;
        out.push({ kind: 'day', label: d, key: 'd' + d });
      }
      out.push({ kind: 'event', ev, types, key: ev.id });
    }
    return out;
  });

  protected deviceName(id: string): string {
    return this.devices.byId(id)?.name ?? 'Caméra';
  }

  protected trackRow = (_: number, r: Row) => r.key;
}
