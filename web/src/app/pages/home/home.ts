import { Component, inject, signal, OnDestroy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DevicesService, typeLabel } from '../../core/devices.service';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-home',
  imports: [RouterLink],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home implements OnDestroy {
  protected devices = inject(DevicesService);
  protected auth = inject(AuthService);
  protected typeLabel = typeLabel;
  protected clock = signal(new Date());
  private timer = setInterval(() => this.clock.set(new Date()), 1000);

  protected pad(n: number): string {
    return String(n).padStart(2, '0');
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }
}
