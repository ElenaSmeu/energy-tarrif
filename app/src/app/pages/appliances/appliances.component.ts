import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import type {
  ApplianceDto,
  ApplianceProgramDto,
  FeaturesDto,
  ManualImportResultDto,
  PricePointDto,
  ProgramCostDto,
  RecommendationDto,
} from '@energy/shared-types';
import { ApiService, ApplianceInput } from '../../core/api.service';
import { catchError, forkJoin, of } from 'rxjs';
import { formatTime, viennaDateKey, viennaDayStart } from '../../core/vienna-time';
import { PriceChartComponent } from '../../shared/price-chart/price-chart.component';
import { ApplianceDialogComponent } from './appliance-dialog.component';
import { ManualChatComponent, ManualChatData } from './manual-chat.component';
import { ManualImportDialogComponent, ManualImportDialogData } from './manual-import-dialog.component';
import { ProgramsTableComponent } from './programs-table.component';

export type Day = 'today' | 'tomorrow';
interface RecState {
  rec?: RecommendationDto;
  error?: string;
}
interface ManualState {
  programs: ApplianceProgramDto[];
  costs: ProgramCostDto[];
  documentId: string | null;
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
  imports: [MatButtonModule, MatButtonToggleModule, MatCardModule, PriceChartComponent, ProgramsTableComponent],
  template: `
    <div class="head">
      <h1>Appliances</h1>
      <span class="actions">
        @if (features()?.aiAllowed) {
          <button mat-stroked-button type="button" (click)="openImport()" data-test="import">Import from manual</button>
        }
        <button mat-flat-button type="button" (click)="openDialog()" data-test="new">New appliance</button>
      </span>
    </div>
    @if (notes().length) {
      <ul class="notes" data-test="import-notes">
        @for (n of notes(); track $index) {
          <li>{{ n }}</li>
        }
      </ul>
    }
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
          @if (a.hasManual) {
            @let m = manual()[a.id];
            @if (m) {
              <app-programs-table
                [appliance]="a"
                [programs]="m.programs"
                [costs]="m.costs"
                [documentId]="m.documentId"
                [standbyW]="standby()[a.id] ?? null"
                [readonly]="!features()?.aiAllowed"
                (changed)="loadAppliances()"
              />
            }
          }
        </mat-card-content>
        <mat-card-actions>
          <button mat-button type="button" (click)="openDialog(a)">Edit</button>
          @if (features()?.aiAllowed && a.hasManual) {
            <button mat-button type="button" (click)="openChat(a)" data-test="ask">Ask the manual</button>
          }
          @if (features()?.aiAllowed) {
            <button mat-button type="button" (click)="openImport(a)" data-test="attach">
              {{ a.hasManual ? 'Replace manual' : 'Attach manual' }}
            </button>
          }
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
    .actions {
      display: flex;
      gap: 8px;
    }
    .notes {
      color: var(--mat-sys-on-surface-variant);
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
  readonly features = signal<FeaturesDto | null>(null);
  readonly manual = signal<Record<string, ManualState>>({});
  /** Standby power is reported by the import only (not stored); kept for this session. */
  readonly standby = signal<Record<string, number | null>>({});
  readonly notes = signal<string[]>([]);

  constructor() {
    this.api.features().subscribe({ next: (f) => this.features.set(f), error: () => undefined });
    this.loadAppliances();
  }

  protected euro(ct: number): string {
    return `€${(ct / 100).toFixed(2)}`;
  }

  setDay(d: Day): void {
    this.day.set(d);
    this.loadRecommendations();
  }

  loadAppliances(): void {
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
    this.loadManuals(date);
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

  private loadManuals(date: string): void {
    for (const a of this.appliances().filter((x) => x.hasManual)) {
      forkJoin({
        programs: this.api.programs(a.id),
        costs: this.api.programCosts(a.id, date).pipe(catchError(() => of([] as ProgramCostDto[]))),
        docs: this.api.manuals(a.id),
      }).subscribe({
        next: ({ programs, costs, docs }) => {
          if (this.dateKey() !== date) return;
          const ready = docs.find((d) => d.status === 'READY') ?? null;
          this.manual.update((m) => ({ ...m, [a.id]: { programs, costs, documentId: ready?.id ?? null } }));
        },
        error: () => this.error.set(`Could not load the programs for ${a.name}.`),
      });
    }
  }

  openImport(existing?: ApplianceDto): void {
    const f = this.features();
    if (!f) return;
    this.dialog
      .open<ManualImportDialogComponent, ManualImportDialogData, ManualImportResultDto>(ManualImportDialogComponent, {
        data: { uploadMode: f.uploadMode, applianceId: existing?.id },
        disableClose: true,
      })
      .afterClosed()
      .subscribe((result) => {
        if (!result) return;
        this.error.set(null);
        this.standby.update((s) => ({ ...s, [result.appliance.id]: result.standbyW }));
        this.notes.set(result.notes);
        this.loadAppliances();
      });
  }

  openChat(a: ApplianceDto): void {
    this.dialog.open<ManualChatComponent, ManualChatData>(ManualChatComponent, {
      data: { appliance: a, documentId: this.manual()[a.id]?.documentId ?? null },
      width: 'min(640px, 100vw)',
      maxWidth: '100vw',
      autoFocus: 'input',
    });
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
