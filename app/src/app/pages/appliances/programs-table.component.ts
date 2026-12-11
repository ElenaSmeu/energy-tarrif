import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import type { ApplianceDto, ApplianceProgramDto, ProgramCostDto } from '@energy/shared-types';
import { ApiService } from '../../core/api.service';
import { formatTime } from '../../core/vienna-time';

export const euro = (ct: number): string => `€${(ct / 100).toFixed(2)}`;
export const hoursMin = (min: number): string =>
  `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}`;

@Component({
  selector: 'app-programs-table',
  template: `
    <table class="programs">
      <thead>
        <tr>
          @if (!readonly()) {
            <th><span class="sr-only">Default</span></th>
          }
          <th>Program</th>
          <th>kWh</th>
          <th>Duration</th>
          <th>Source</th>
          <th>Now</th>
          <th>Cheapest</th>
          <th>/month</th>
        </tr>
      </thead>
      <tbody>
        @for (p of programs(); track p.id) {
          @let c = costById()[p.id];
          <tr data-test="program-row" [class.selected]="p.id === appliance().selectedProgramId">
            @if (!readonly()) {
              <td>
                <input
                  type="radio"
                  [name]="'program-' + appliance().id"
                  [checked]="p.id === appliance().selectedProgramId"
                  [disabled]="!p.complete"
                  (change)="select(p)"
                  [attr.aria-label]="'Use ' + p.name"
                />
              </td>
            }
            <td>
              {{ p.name }}
              @if (p.origin === 'USER') {
                <span class="edited">(edited)</span>
              }
            </td>
            <td>
              @if (readonly()) {
                {{ p.energyKwh ?? '—' }}
              } @else {
                <input
                  data-test="kwh-input"
                  type="number"
                  min="0"
                  step="0.01"
                  [value]="p.energyKwh ?? ''"
                  (change)="save(p, { energyKwh: num($event) })"
                  [attr.aria-label]="'kWh for ' + p.name"
                />
              }
            </td>
            <td>
              @if (readonly()) {
                {{ p.durationMin !== null ? hoursMin(p.durationMin) : '—' }}
              } @else {
                <input
                  data-test="duration-input"
                  type="number"
                  min="1"
                  step="1"
                  [value]="p.durationMin ?? ''"
                  (change)="save(p, { durationMin: num($event) })"
                  [attr.aria-label]="'Minutes for ' + p.name"
                />
                @if (p.durationMin !== null) {
                  <span class="hint">{{ hoursMin(p.durationMin) }}</span>
                }
              }
            </td>
            <td>
              @for (page of p.sourcePages; track page) {
                @if (documentId()) {
                  <a href="" data-test="page-link" (click)="openPage($event, page)">p.{{ page }}</a>
                } @else {
                  <span>p.{{ page }}</span>
                }
              }
            </td>
            @if (p.complete) {
              <td>{{ c?.nowCt != null ? euro(c!.nowCt!) : '—' }}</td>
              <td>
                @if (c?.cheapest; as ch) {
                  {{ euro(ch.estimatedCostCt) }} at {{ formatTime(ch.startsAt) }}
                } @else {
                  —
                }
              </td>
              <td>
                @if (c?.monthlyCt != null) {
                  {{ euro(c!.monthlyCt!) }}
                  <span class="hint">based on {{ c!.basisDays }} days</span>
                } @else {
                  <span class="hint">no price history yet</span>
                }
              </td>
            } @else {
              <td colspan="3" class="missing">not found in manual ({{ missing(p) }})</td>
            }
          </tr>
        }
      </tbody>
    </table>
    @if (error()) {
      <p class="error" data-test="programs-error">{{ error() }}</p>
    }
    <p class="foot">
      @if (standbyW() !== null) {
        Standby {{ standbyW() }} W ·
      }
      Assumes even consumption over the run · {{ appliance().cyclesPerWeek }} runs per week
    </p>
  `,
  styles: `
    .programs {
      border-collapse: collapse;
      width: 100%;
      margin: 8px 0;
    }
    th,
    td {
      text-align: left;
      padding: 4px 8px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }
    input[type='number'] {
      width: 5em;
    }
    .hint,
    .edited,
    .foot {
      color: var(--mat-sys-on-surface-variant);
      font-size: 0.9em;
    }
    .missing {
      font-style: italic;
    }
    .error {
      color: var(--mat-sys-error);
    }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
  `,
})
export class ProgramsTableComponent {
  private readonly api = inject(ApiService);

  readonly appliance = input.required<ApplianceDto>();
  readonly programs = input.required<ApplianceProgramDto[]>();
  readonly costs = input<ProgramCostDto[]>([]);
  readonly readonly = input(true);
  readonly documentId = input<string | null>(null);
  readonly standbyW = input<number | null>(null);
  /** Emitted after a successful edit or selection, so the parent reloads. */
  readonly changed = output<void>();

  readonly error = signal<string | null>(null);
  readonly costById = computed(() => Object.fromEntries(this.costs().map((c) => [c.programId, c])));
  protected readonly euro = euro;
  protected readonly hoursMin = hoursMin;
  protected readonly formatTime = formatTime;

  protected num(e: Event): number {
    return Number((e.target as HTMLInputElement).value);
  }

  protected missing(p: ApplianceProgramDto): string {
    return [p.energyKwh === null ? 'kWh' : null, p.durationMin === null ? 'duration' : null]
      .filter(Boolean)
      .join(', ');
  }

  save(p: ApplianceProgramDto, body: { energyKwh?: number; durationMin?: number }): void {
    const value = body.energyKwh ?? body.durationMin;
    if (value === undefined || !Number.isFinite(value) || value < 0) return;
    this.error.set(null);
    this.api.updateProgram(this.appliance().id, p.id, body).subscribe({
      next: () => this.changed.emit(),
      error: (e: HttpErrorResponse) => this.showError(e, 'Could not save the program.'),
    });
  }

  select(p: ApplianceProgramDto): void {
    this.error.set(null);
    this.api.selectProgram(this.appliance().id, p.id).subscribe({
      next: () => this.changed.emit(),
      error: (e: HttpErrorResponse) => this.showError(e, 'Could not select the program.'),
    });
  }

  openPage(event: Event, page: number): void {
    event.preventDefault();
    const docId = this.documentId();
    if (!docId) return;
    this.api.manualLink(docId).subscribe({
      next: ({ url }) => window.open(`${url}#page=${page}`, '_blank', 'noopener'),
      error: () => this.error.set('Could not open the manual.'),
    });
  }

  private showError(e: HttpErrorResponse, fallback: string): void {
    const m = (e.error as { message?: string | string[] } | null)?.message;
    this.error.set(e.status === 400 && m ? (Array.isArray(m) ? m.join(', ') : m) : fallback);
  }
}
