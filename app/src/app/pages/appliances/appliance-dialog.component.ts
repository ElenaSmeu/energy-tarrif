import { Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { ApplianceDto } from '@energy/shared-types';
import type { ApplianceInput } from '../../core/api.service';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

@Component({
  selector: 'app-appliance-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  template: `
    <h2 mat-dialog-title>{{ data ? 'Edit appliance' : 'New appliance' }}</h2>
    <form [formGroup]="form" (ngSubmit)="save()">
      <mat-dialog-content class="fields">
        <mat-form-field>
          <mat-label>Name</mat-label>
          <input matInput formControlName="name" maxlength="80" data-test="name" />
          @if (form.controls.name.invalid) {
            <mat-error>Name is required (max 80 characters)</mat-error>
          }
        </mat-form-field>
        <mat-form-field>
          <mat-label>Duration (minutes)</mat-label>
          <input matInput type="number" step="15" formControlName="durationMin" />
          @if (form.controls.durationMin.invalid) {
            <mat-error>15 to 1440, in steps of 15</mat-error>
          }
        </mat-form-field>
        <mat-form-field>
          <mat-label>Power (kW)</mat-label>
          <input matInput type="number" step="0.1" formControlName="powerKw" />
          @if (form.controls.powerKw.invalid) {
            <mat-error>0.1 to 50</mat-error>
          }
        </mat-form-field>
        <mat-form-field>
          <mat-label>Earliest start (HH:mm)</mat-label>
          <input matInput type="time" formControlName="earliestStart" />
        </mat-form-field>
        <mat-form-field>
          <mat-label>Latest end (HH:mm)</mat-label>
          <input matInput type="time" formControlName="latestEnd" />
        </mat-form-field>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancel</button>
        <button mat-flat-button type="submit" [disabled]="form.invalid" data-test="save">Save</button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    .fields {
      display: flex;
      flex-direction: column;
      min-width: 320px;
    }
  `,
})
export class ApplianceDialogComponent {
  protected readonly data = inject<ApplianceDto | null>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<ApplianceDialogComponent, ApplianceInput>>(MatDialogRef);

  readonly form = new FormGroup({
    name: new FormControl(this.data?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(80)],
    }),
    durationMin: new FormControl<number | null>(this.data?.durationMin ?? 120, [
      Validators.required,
      Validators.min(15),
      Validators.max(1440),
      (c) => (Number.isInteger(c.value / 15) ? null : { step: true }),
    ]),
    powerKw: new FormControl<number | null>(this.data?.powerKw ?? 1, [
      Validators.required,
      Validators.min(0.1),
      Validators.max(50),
    ]),
    earliestStart: new FormControl(this.data?.earliestStart ?? '00:00', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(HHMM)],
    }),
    latestEnd: new FormControl(this.data?.latestEnd ?? '23:59', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(HHMM)],
    }),
  });

  save(): void {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.ref.close({
      name: v.name,
      durationMin: v.durationMin as number,
      powerKw: v.powerKw as number,
      earliestStart: v.earliestStart,
      latestEnd: v.latestEnd,
    });
  }
}
