import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ApplianceDialogComponent } from './appliance-dialog.component';

describe('ApplianceDialogComponent', () => {
  function create() {
    TestBed.configureTestingModule({
      imports: [ApplianceDialogComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: null },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
      ],
    });
    const f = TestBed.createComponent(ApplianceDialogComponent);
    f.detectChanges();
    return f.componentInstance;
  }
  const ok = { name: 'W', durationMin: 120, powerKw: 1, earliestStart: '00:00', latestEnd: '06:00' };

  it('accepts valid values and rejects out-of-range ones', () => {
    const c = create();
    c.form.patchValue(ok);
    expect(c.form.valid).toBe(true);
    for (const bad of [
      { name: '' },
      { name: 'x'.repeat(81) },
      { durationMin: 10 },
      { durationMin: 1455 },
      { durationMin: 20 },
      { powerKw: 0.05 },
      { powerKw: 51 },
      { earliestStart: '25:00' },
      { latestEnd: '' },
    ]) {
      c.form.patchValue({ ...ok, ...bad });
      expect(c.form.valid, JSON.stringify(bad)).toBe(false);
    }
  });
});
