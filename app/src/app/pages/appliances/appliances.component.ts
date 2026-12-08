import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import type { ApplianceDto, PricePointDto, RecommendationDto } from '@energy/shared-types';
import { ApiService, ApplianceInput } from '../../core/api.service';
import { formatTime, viennaDateKey, viennaDayStart } from '../../core/vienna-time';
import { PriceChartComponent } from '../../shared/price-chart/price-chart.component';
import { ApplianceDialogComponent } from './appliance-dialog.component';

export type Day = 'today' | 'tomorrow';
interface RecState {
  rec?: RecommendationDto;
  error?: string;
}

const GENERIC_ERROR = 'Could not load the recommendation.';

function recError(e: unknown): string {
  if (e instanceof HttpErrorResponse && e.status === 409) {
    const m = (e.error as { message?: string | string[] } | null)?.message;
    const text = Array.isArray(m) ? m.join(', ') : m;
    if (text) return text;
  }
  return GENERIC_ERROR;
}

@Component({
  selector: 'app-appliances',
  imports: [MatButtonModule, MatButtonToggleModule, MatCardModule, PriceChartComponent],
  template: `
    <div class="head">
      <h1>Appliances</h1>
      <button mat-flat-button type="button" (click)="openDialog()" data-test="new">New appliance</button>
    </div>
    <mat-button-toggle-group [value]="day()" (change)="setDay($event.value)" aria-label="Day" hideSingleSelectionIndicator>
      <mat-button-toggle value="today">Today</mat-button-toggle>
      <mat-button-toggle value="tomorrow">Tomorrow</mat-button-toggle>
    </mat-button-toggle-group>
    <span class="date" data-test="date">{{ dateKey() }}</span>
    @if (error()) {
      <p class="error" data-test="error">{{ error() }}</p>
    }
    @for (a of appliances(); track a.id) {
      <mat-card class="card" data-test="appliance">
        <mat-card-header>
          <mat-card-title>{{ a.name }}</mat-card-title>
          <mat-card-subtitle>
            {{ a.durationMin }} min, {{ a.powerKw }} kW, allowed {{ a.earliestStart }} - {{ a.latestEnd }}
          </mat-card-subtitle>
        </mat-card-header>
        <mat-card-content>
          @let r = results()[a.id];
          @if (r?.error) {
            <p class="error" data-test="rec-error">{{ r?.error }}</p>
          } @else if (r?.rec; as rec) {
            <p>
              Best start-end (Vienna):
              <strong data-test="rec-window">{{ formatTime(rec.startsAt) }} - {{ formatTime(rec.endsAt) }}</strong>
            </p>
            <p>
              Average: <span data-test="rec-avg">{{ rec.avgCtKwh.toFixed(3) }} ct/kWh incl. VAT</span> &middot; Cost:
              <span data-test="rec-cost">{{ euro(rec.estimatedCostCt) }}</span>
            </p>
            <app-price-chart [points]="points()" [highlight]="{ startsAt: rec.startsAt, endsAt: rec.endsAt }" />
          } @else {
            <p>Loading recommendation...</p>
          }
        </mat-card-content>
        <mat-card-actions>
          <button mat-button type="button" (click)="openDialog(a)">Edit</button>
          <button mat-button type="button" (click)="remove(a)">Delete</button>
        </mat-card-actions>
      </mat-card>
    } @empty {
      <p>No appliances yet.</p>
    }
  `,
  styles: `
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .date {
      margin-left: 12px;
    }
    .card {
      margin-top: 16px;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class AppliancesComponent {
  private readonly api = inject(ApiService);
  private readonly dialog = inject(MatDialog);

  protected readonly formatTime = formatTime;
  readonly day = signal<Day>('today');
  readonly dateKey = computed(() => viennaDateKey(viennaDayStart(new Date(), this.day() === 'today' ? 0 : 1)));
  readonly appliances = signal<ApplianceDto[]>([]);
  readonly results = signal<Record<string, RecState>>({});
  readonly points = signal<PricePointDto[]>([]);
  readonly error = signal<string | null>(null);

  constructor() {
    this.loadAppliances();
  }

  protected euro(ct: number): string {
    return `€${(ct / 100).toFixed(2)}`;
  }

  setDay(d: Day): void {
    this.day.set(d);
    this.loadRecommendations();
  }

  private loadAppliances(): void {
    this.api.appliances().subscribe({
      next: (l) => {
        this.appliances.set(l);
        this.loadRecommendations();
      },
      error: () => this.error.set('Could not load appliances.'),
    });
  }

  private loadRecommendations(): void {
    const date = this.dateKey();
    const offset = this.day() === 'today' ? 0 : 1;
    const start = viennaDayStart(new Date(), offset);
    this.results.set({});
    this.points.set([]);
    // The window may run past midnight, so fetch the chosen day plus the next one.
    this.api.priceRange(start.toISOString(), viennaDayStart(start, 2).toISOString()).subscribe({
      next: (p) => {
        if (this.dateKey() === date) this.points.set(p);
      },
      error: () => undefined,
    });
    for (const a of this.appliances()) {
      const put = (s: RecState) => {
        if (this.dateKey() === date) this.results.update((r) => ({ ...r, [a.id]: s }));
      };
      this.api.recommendation(a.id, date).subscribe({
        next: (rec) => put({ rec }),
        error: (e) => put({ error: recError(e) }),
      });
    }
  }

  openDialog(existing?: ApplianceDto): void {
    this.dialog
      .open<ApplianceDialogComponent, ApplianceDto | null, ApplianceInput>(ApplianceDialogComponent, {
        data: existing ?? null,
      })
      .afterClosed()
      .subscribe((v) => {
        if (!v) return;
        this.error.set(null);
        const req = existing ? this.api.updateAppliance(existing.id, v) : this.api.createAppliance(v);
        req.subscribe({
          next: () => this.loadAppliances(),
          error: (e: HttpErrorResponse) => {
            const m = e.error?.message;
            this.error.set(e.status === 400 && m ? (Array.isArray(m) ? m.join(', ') : m) : 'Could not save the appliance.');
          },
        });
      });
  }

  remove(a: ApplianceDto): void {
    if (!window.confirm(`Delete appliance "${a.name}"?`)) return;
    this.error.set(null);
    this.api.deleteAppliance(a.id).subscribe({
      next: () => this.loadAppliances(),
      error: () => this.error.set('Could not delete the appliance.'),
    });
  }
}
