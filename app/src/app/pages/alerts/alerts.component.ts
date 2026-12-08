import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatListModule } from '@angular/material/list';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTableModule } from '@angular/material/table';
import { catchError, of } from 'rxjs';
import type { AlertDto, AlertEventDto } from '@energy/shared-types';
import { ApiService, AlertInput } from '../../core/api.service';
import { formatDateTime } from '../../core/vienna-time';
import { AlertDialogComponent } from './alert-dialog.component';

@Component({
  selector: 'app-alerts',
  imports: [MatButtonModule, MatCardModule, MatListModule, MatSlideToggleModule, MatTableModule],
  template: `
    <div class="head">
      <h1>Alerts</h1>
      <button mat-flat-button type="button" (click)="openDialog()" data-test="new">New alert</button>
    </div>
    @if (error()) {
      <p class="error" data-test="error">{{ error() }}</p>
    }
    <table mat-table [dataSource]="alerts()" class="table">
      <ng-container matColumnDef="name">
        <th mat-header-cell *matHeaderCellDef>Name</th>
        <td mat-cell *matCellDef="let a">{{ a.name }}</td>
      </ng-container>
      <ng-container matColumnDef="direction">
        <th mat-header-cell *matHeaderCellDef>Direction</th>
        <td mat-cell *matCellDef="let a">{{ a.direction === 'BELOW' ? 'Below' : 'Above' }}</td>
      </ng-container>
      <ng-container matColumnDef="threshold">
        <th mat-header-cell *matHeaderCellDef>Threshold (ct/kWh incl. VAT)</th>
        <td mat-cell *matCellDef="let a">{{ a.thresholdCt }}</td>
      </ng-container>
      <ng-container matColumnDef="active">
        <th mat-header-cell *matHeaderCellDef>Active</th>
        <td mat-cell *matCellDef="let a">
          <mat-slide-toggle [checked]="a.active" (change)="toggle(a, $event.checked)" aria-label="Active" />
        </td>
      </ng-container>
      <ng-container matColumnDef="actions">
        <th mat-header-cell *matHeaderCellDef></th>
        <td mat-cell *matCellDef="let a">
          <button mat-button type="button" (click)="openDialog(a)">Edit</button>
          <button mat-button type="button" (click)="remove(a)">Delete</button>
        </td>
      </ng-container>
      <tr mat-header-row *matHeaderRowDef="columns"></tr>
      <tr mat-row *matRowDef="let row; columns: columns" data-test="alert-row"></tr>
    </table>
    @if (alerts().length === 0) {
      <p>No alerts yet.</p>
    }

    <h2>Recent events</h2>
    <mat-card>
      <mat-list>
        @for (e of events(); track e.id) {
          <mat-list-item data-test="event">
            {{ e.alertName }}: {{ e.valueCtKwh }} ct/kWh at {{ formatDateTime(e.slotStartsAt) }}
          </mat-list-item>
        } @empty {
          <mat-list-item>No events yet.</mat-list-item>
        }
      </mat-list>
    </mat-card>
  `,
  styles: `
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .table {
      width: 100%;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class AlertsComponent {
  private readonly api = inject(ApiService);
  private readonly dialog = inject(MatDialog);

  protected readonly columns = ['name', 'direction', 'threshold', 'active', 'actions'];
  protected readonly formatDateTime = formatDateTime;
  readonly alerts = signal<AlertDto[]>([]);
  readonly events = signal<AlertEventDto[]>([]);
  readonly error = signal<string | null>(null);

  constructor() {
    this.reload();
  }

  private reload(): void {
    this.api.alerts().subscribe({
      next: (a) => this.alerts.set(a),
      error: () => this.error.set('Could not load alerts.'),
    });
    this.api
      .alertEvents(50)
      .pipe(catchError(() => of([] as AlertEventDto[])))
      // Newest first, whatever order the server returns.
      .subscribe((e) => this.events.set([...e].sort((a, b) => Date.parse(b.triggeredAt) - Date.parse(a.triggeredAt))));
  }

  private fail = () => this.error.set('Action failed. Please try again.');

  openDialog(existing?: AlertDto): void {
    this.dialog
      .open<AlertDialogComponent, AlertDto | null, AlertInput>(AlertDialogComponent, { data: existing ?? null })
      .afterClosed()
      .subscribe((v) => {
        if (!v) return;
        this.error.set(null);
        const req = existing ? this.api.updateAlert(existing.id, v) : this.api.createAlert(v);
        req.subscribe({ next: () => this.reload(), error: this.fail });
      });
  }

  toggle(a: AlertDto, active: boolean): void {
    this.error.set(null);
    this.api.updateAlert(a.id, { active }).subscribe({
      next: (u) => this.alerts.update((l) => l.map((x) => (x.id === u.id ? u : x))),
      error: () => {
        this.fail();
        this.reload();
      },
    });
  }

  remove(a: AlertDto): void {
    if (!window.confirm(`Delete alert "${a.name}"?`)) return;
    this.error.set(null);
    this.api.deleteAlert(a.id).subscribe({ next: () => this.reload(), error: this.fail });
  }
}
