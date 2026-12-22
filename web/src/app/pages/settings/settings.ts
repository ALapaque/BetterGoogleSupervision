import { Component, computed, inject, signal } from '@angular/core';
import { DevicesService, Device } from '../../core/devices.service';
import { SettingsService, QuietRange } from '../../core/settings.service';
import { AuthService } from '../../core/auth.service';
import { EventKind, KIND_LABELS, KIND_ORDER, TRAIT_KIND } from '../../core/events.service';

@Component({
  selector: 'app-settings',
  templateUrl: './settings.html',
  styleUrl: './settings.scss',
})
export class Settings {
  protected devices = inject(DevicesService);
  protected s = inject(SettingsService);
  protected auth = inject(AuthService);
  protected labels = KIND_LABELS;
  protected newStart = signal('23:00');
  protected newEnd = signal('07:00');

  protected cams = computed(() =>
    this.devices.devices().map((d) => ({ device: d, kinds: this.kindsOf(d) })).filter((c) => c.kinds.length),
  );

  private kindsOf(d: Device): EventKind[] {
    const set = new Set(d.events.map((t) => TRAIT_KIND[t]).filter(Boolean));
    return KIND_ORDER.filter((k) => set.has(k));
  }

  protected isOn(deviceId: string, k: EventKind): boolean {
    return this.s.settings().rules[deviceId]?.includes(k) ?? false;
  }

  protected isShown(deviceId: string, k: EventKind): boolean {
    return !this.s.settings().hidden[deviceId]?.includes(k);
  }

  protected addQuiet(): void {
    const r: QuietRange = { start: this.newStart(), end: this.newEnd() };
    if (!r.start || !r.end || r.start === r.end) return;
    void this.s.save({ quietHours: [...this.s.settings().quietHours, r] });
  }

  protected removeQuiet(i: number): void {
    void this.s.save({ quietHours: this.s.settings().quietHours.filter((_, j) => j !== i) });
  }

  protected value(e: Event): string {
    return (e.target as HTMLInputElement).value;
  }
}
