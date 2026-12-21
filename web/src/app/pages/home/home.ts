import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { DevicesService } from '../../core/devices.service';
import { AuthService } from '../../core/auth.service';
import { CamTile } from './cam-tile/cam-tile';

const MOSAIC_KEY = 'vigie.mosaic';

@Component({
  selector: 'app-home',
  imports: [CamTile],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home implements OnDestroy {
  protected devices = inject(DevicesService);
  protected auth = inject(AuthService);
  protected clock = signal(new Date());
  protected mosaic = signal(localStorage.getItem(MOSAIC_KEY) === '1');
  /** Coupe les flux quand l'onglet / la PWA passe en arrière-plan. */
  protected visible = signal(!document.hidden);

  /** Caméras lisibles en premier, RTSP à la fin. */
  protected sorted = computed(() =>
    [...this.devices.devices()].sort(
      (a, b) => +b.protocols.includes('WEB_RTC') - +a.protocols.includes('WEB_RTC') || a.name.localeCompare(b.name),
    ),
  );

  private timer = setInterval(() => this.clock.set(new Date()), 1000);
  private onVisibility = () => this.visible.set(!document.hidden);

  constructor() {
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  protected toggleMosaic(): void {
    this.mosaic.update((m) => !m);
    localStorage.setItem(MOSAIC_KEY, this.mosaic() ? '1' : '0');
  }

  protected pad(n: number): string {
    return String(n).padStart(2, '0');
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }
}
