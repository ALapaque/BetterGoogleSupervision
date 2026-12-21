import { Component, computed, inject, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { switchMap } from 'rxjs';
import { DevicesService } from '../../core/devices.service';
import { EventsService, KIND_LABELS, KIND_ORDER, formatWhen } from '../../core/events.service';
import { EventMedia } from '../../shared/event-media';

@Component({
  selector: 'app-event-detail',
  imports: [RouterLink, EventMedia],
  template: `
    <a class="back mono" routerLink="/events">← Événements</a>
    @if (ev(); as e) {
      <app-event-media class="media" [path]="e.mediaPath" [kind]="e.mediaKind" [autoplay]="true" [controls]="e.mediaKind === 'clip'" />
      <h1>{{ device()?.name ?? 'Caméra' }}</h1>
      <p class="kinds">
        @for (k of kinds(); track k) { <span class="mono k" [attr.data-k]="k">{{ labels[k] }}</span> }
      </p>
      <dl class="mono">
        <dt>Début</dt><dd>{{ formatWhen(e.startedAt) }} · {{ e.startedAt.toDate().toLocaleTimeString('fr-BE') }}</dd>
        @if (e.endedAt) { <dt>Fin</dt><dd>{{ e.endedAt.toDate().toLocaleTimeString('fr-BE') }}</dd> }
        <dt>État</dt><dd>{{ e.state === 'ENDED' ? 'terminé' : 'en cours' }}</dd>
        @if (!e.mediaPath) { <dt>Média</dt><dd>cette caméra n'en fournit pas via l'API</dd> }
      </dl>
      @if (device()?.protocols?.includes('WEB_RTC')) {
        <a class="btn primary" [routerLink]="['/live', e.deviceId]"><span class="dot"></span> Voir en direct</a>
      }
    } @else if (ev() === null) {
      <p class="mono missing">Événement introuvable (supprimé après 30 jours ?).</p>
    }
  `,
  styles: `
    :host { display: block; padding: calc(var(--gutter) + var(--safe-top)) var(--gutter) var(--gutter); max-width: 960px; margin: 0 auto; }
    .back { color: var(--muted); text-decoration: none; display: inline-block; margin-bottom: 1rem; &:hover { color: var(--amber); } }
    .media { aspect-ratio: 16 / 9; border: 1px solid var(--line); animation: rise .4s both; }
    h1 { margin: 1.2rem 0 .4rem; font-size: clamp(2rem, 7vw, 3.6rem); line-height: .9; font-weight: 800; text-transform: uppercase; font-variation-settings: 'wdth' 66; }
    .kinds { display: flex; gap: .8rem; margin: 0 0 1.2rem; }
    .k { color: var(--amber); }
    .k[data-k='person'] { color: #7fc8ff; } .k[data-k='motion'] { color: var(--muted); } .k[data-k='sound'] { color: #c79bff; }
    dl { display: grid; grid-template-columns: max-content 1fr; gap: .6rem 1.4rem; margin: 0 0 1.6rem; }
    dt { color: var(--faint); } dd { margin: 0; color: var(--text); text-transform: none; }
    .btn { text-decoration: none; }
    .missing { color: var(--muted); }
  `,
})
export class EventDetail {
  readonly id = input.required<string>();
  private devicesSvc = inject(DevicesService);
  private events = inject(EventsService);
  protected labels = KIND_LABELS;
  protected formatWhen = formatWhen;
  protected ev = toSignal(toObservable(this.id).pipe(switchMap((id) => this.events.watchOne(id))));
  protected device = computed(() => (this.ev() ? this.devicesSvc.byId(this.ev()!.deviceId) : undefined));
  protected kinds = computed(() => KIND_ORDER.filter((k) => this.ev()?.types.includes(k)));
}
