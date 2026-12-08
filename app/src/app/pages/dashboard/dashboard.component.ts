import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatCardModule } from '@angular/material/card';
import { MatListModule } from '@angular/material/list';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { catchError, of } from 'rxjs';
import type { AlertEventDto, PricePointDto } from '@energy/shared-types';
import { ApiService } from '../../core/api.service';
import { cheapestWindow, SLOT_MS } from '../../core/cheapest-window';
import { formatDateTime, formatTime, viennaDayStart } from '../../core/vienna-time';
import { PriceChartComponent } from '../../shared/price-chart/price-chart.component';

@Component({
  selector: 'app-dashboard',
  imports: [MatCardModule, MatListModule, MatProgressBarModule, PriceChartComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent {
  private readonly api = inject(ApiService);

  private readonly nowSignal = signal(new Date());
  /** Current time, refreshed every 60s so the current slot and cheapest window stay live. */
  protected readonly now = this.nowSignal.asReadonly();

  protected readonly formatTime = formatTime;
  protected readonly formatDateTime = formatDateTime;

  readonly error = signal<string | null>(null);
  readonly loaded = signal(false);
  readonly points = signal<PricePointDto[]>([]);
  readonly events = toSignal(
    this.api.alertEvents(5).pipe(catchError(() => of([] as AlertEventDto[]))),
    { initialValue: [] as AlertEventDto[] },
  );

  readonly current = computed(() => {
    const t = this.now().getTime();
    return this.points().find((p) => {
      const s = Date.parse(p.startsAt);
      return s <= t && t < s + SLOT_MS;
    });
  });
  readonly window = computed(() => cheapestWindow(this.points(), this.now()));

  constructor() {
    const timer = setInterval(() => this.nowSignal.set(new Date()), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    const n = this.now();
    // Today and tomorrow (Vienna calendar days).
    this.api.priceRange(viennaDayStart(n).toISOString(), viennaDayStart(n, 2).toISOString()).subscribe({
      next: (p) => {
        this.points.set(p);
        this.loaded.set(true);
      },
      error: () => {
        this.error.set('Could not load prices.');
        this.loaded.set(true);
      },
    });
  }
}
