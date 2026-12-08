import { Component, inject } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import type { AlertDirection, AlertDto } from '@energy/shared-types';
import type { AlertInput } from '../../core/api.service';

@Component({
  selector: 'app-alert-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  template: `
    <h2 mat-dialog-title>{{ data ? 'Edit alert' : 'New alert' }}</h2>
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
          <mat-label>Direction</mat-label>
          <mat-select formControlName="direction">
            <mat-option value="BELOW">Below threshold</mat-option>
            <mat-option value="ABOVE">Above threshold</mat-option>
          </mat-select>
        </mat-form-field>
        <mat-form-field>
          <mat-label>Threshold (ct/kWh incl. VAT)</mat-label>
          <input matInput type="number" formControlName="thresholdCt" data-test="threshold" />
          @if (form.controls.thresholdCt.invalid) {
            <mat-error>Enter a value between -100 and 1000</mat-error>
          }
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
export class AlertDialogComponent {
  protected readonly data = inject<AlertDto | null>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<AlertDialogComponent, AlertInput>>(MatDialogRef);

  readonly form = new FormGroup({
    name: new FormControl(this.data?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(80)],
    }),
    direction: new FormControl<AlertDirection>(this.data?.direction ?? 'BELOW', { nonNullable: true }),
    thresholdCt: new FormControl<number | null>(this.data?.thresholdCt ?? null, [
      Validators.required,
      Validators.min(-100),
      Validators.max(1000),
    ]),
  });

  save(): void {
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.ref.close({ name: v.name, direction: v.direction, thresholdCt: v.thresholdCt as number });
  }
}
