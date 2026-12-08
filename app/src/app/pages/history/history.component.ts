import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { NgxEchartsDirective } from 'ngx-echarts';
import type { EChartsCoreOption } from 'echarts/core';
import type { PriceStatsDto } from '@energy/shared-types';
import { ApiService } from '../../core/api.service';
import { viennaDateKey, viennaDayStart } from '../../core/vienna-time';

/** Max inclusive days: the API allows 366 days between `from` and `to`; 365 inclusive days stays inside that even across a DST change. */
export const MAX_DAYS = 365;
const DAY_MS = 86_400_000;

const keyToDate = (k: string) => new Date(`${k}T12:00:00Z`);
const addDays = (k: string, n: number) => viennaDateKey(new Date(keyToDate(k).getTime() + n * DAY_MS));
const dayDiff = (a: string, b: string) => Math.round((keyToDate(b).getTime() - keyToDate(a).getTime()) / DAY_MS);

/** Chart option: avg line plus a min/max band (invisible min + stacked max-min area; 'all' keeps it correct for negative prices). */
export function buildHistoryOptions(s: PriceStatsDto[]): EChartsCoreOption {
  return {
    grid: { left: 48, right: 16, top: 24, bottom: 40 },
    tooltip: {
      trigger: 'axis',
      formatter: (ps: { dataIndex: number }[]) => {
        const d = s[ps[0]!.dataIndex]!;
        return `${d.day}<br/>avg ${d.avg} ct/kWh<br/>min ${d.min} / max ${d.max} (incl. VAT)`;
      },
    },
    xAxis: { type: 'category', data: s.map((d) => d.day) },
    yAxis: { type: 'value', name: 'ct/kWh' },
    series: [
      { type: 'line', stack: 'band', stackStrategy: 'all', data: s.map((d) => d.min), symbol: 'none', lineStyle: { opacity: 0 } },
      {
        type: 'line',
        stack: 'band',
        stackStrategy: 'all',
        data: s.map((d) => +(d.max - d.min).toFixed(3)),
        symbol: 'none',
        lineStyle: { opacity: 0 },
        areaStyle: { opacity: 0.2 },
      },
      { type: 'line', data: s.map((d) => d.avg), showSymbol: s.length < 60 },
    ],
  };
}

@Component({
  selector: 'app-history',
  imports: [FormsModule, MatButtonModule, MatCardModule, NgxEchartsDirective],
  template: `
    <h1>History</h1>
    <div class="range">
      <label>From <input type="date" [ngModel]="from()" (ngModelChange)="from.set($event)" data-test="from" /></label>
      <label>To <input type="date" [ngModel]="to()" (ngModelChange)="to.set($event)" data-test="to" /></label>
      <button mat-flat-button type="button" (click)="load()" [disabled]="!!rangeError()" data-test="apply">Apply</button>
    </div>
    @if (rangeError()) {
      <p class="error" data-test="range-error">{{ rangeError() }}</p>
    }
    @if (error()) {
      <p class="error" data-test="error">{{ error() }}</p>
    }
    <mat-card>
      <mat-card-content>
        @if (stats().length) {
          <div echarts class="chart" [options]="options()" [autoResize]="true" data-test="chart"></div>
        } @else if (loaded()) {
          <p>No price data for this range.</p>
        }
      </mat-card-content>
    </mat-card>
  `,
  styles: `
    .range {
      display: flex;
      gap: 16px;
      align-items: center;
      flex-wrap: wrap;
      margin-bottom: 16px;
    }
    .chart {
      width: 100%;
      height: 400px;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class HistoryComponent {
  private readonly api = inject(ApiService);

  readonly to = signal(viennaDateKey(new Date()));
  readonly from = signal(addDays(this.to(), -29));
  readonly stats = signal<PriceStatsDto[]>([]);
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);

  readonly rangeError = computed(() => {
    const f = this.from();
    const t = this.to();
    if (!f || !t) return 'Select both dates.';
    if (dayDiff(f, t) < 0) return 'The start date must not be after the end date.';
    if (dayDiff(f, t) + 1 > MAX_DAYS) return `The range must not exceed ${MAX_DAYS} days.`;
    return null;
  });

  protected readonly options = computed(() => buildHistoryOptions(this.stats()));

  constructor() {
    this.load();
  }

  load(): void {
    if (this.rangeError()) return;
    const from = viennaDayStart(keyToDate(this.from()));
    const to = viennaDayStart(keyToDate(this.to()), 1); // exclusive end: midnight after the last day
    this.error.set(null);
    this.api.priceStats(from.toISOString(), to.toISOString()).subscribe({
      next: (s) => {
        this.stats.set(s);
        this.loaded.set(true);
      },
      error: () => {
        this.error.set('Could not load price history.');
        this.loaded.set(true);
      },
    });
  }
}
