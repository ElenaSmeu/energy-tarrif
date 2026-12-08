import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { AlertDialogComponent } from './alert-dialog.component';

describe('AlertDialogComponent', () => {
  const close = vi.fn();
  function create(data: unknown = null) {
    TestBed.configureTestingModule({
      imports: [AlertDialogComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const f = TestBed.createComponent(AlertDialogComponent);
    f.detectChanges();
    return f.componentInstance;
  }

  it('is invalid when the threshold is empty', () => {
    const c = create();
    c.form.patchValue({ name: 'Cheap', direction: 'BELOW', thresholdCt: null });
    expect(c.form.valid).toBe(false);
  });

  it('is invalid when the name is longer than 80 characters', () => {
    const c = create();
    c.form.patchValue({ name: 'x'.repeat(81), direction: 'BELOW', thresholdCt: 10 });
    expect(c.form.controls.name.valid).toBe(false);
    c.form.patchValue({ name: 'x'.repeat(80) });
    expect(c.form.valid).toBe(true);
  });

  it('enforces threshold range -100..1000 and a non-empty name', () => {
    const c = create();
    c.form.patchValue({ name: 'a', thresholdCt: -101 });
    expect(c.form.valid).toBe(false);
    c.form.patchValue({ thresholdCt: 1001 });
    expect(c.form.valid).toBe(false);
    c.form.patchValue({ thresholdCt: -100 });
    expect(c.form.valid).toBe(true);
    c.form.patchValue({ name: '' });
    expect(c.form.valid).toBe(false);
  });

  it('closes with the value on save', () => {
    const c = create();
    c.form.patchValue({ name: 'Cheap', direction: 'ABOVE', thresholdCt: 5 });
    c.save();
    expect(close).toHaveBeenCalledWith({ name: 'Cheap', direction: 'ABOVE', thresholdCt: 5 });
  });
});
