import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { AlertsComponent } from './alerts.component';
import { ApiService } from '../../core/api.service';

const alert = { id: 'a1', name: 'Low', direction: 'BELOW', thresholdCt: 10, active: true, createdAt: '2026-12-01T00:00:00Z' };
const events = [
  { id: 'e1', alertId: 'a1', alertName: 'Low', slotStartsAt: '2026-12-02T10:00:00.000Z', valueCtKwh: 8, triggeredAt: '2026-12-02T09:00:00Z' },
];

describe('AlertsComponent', () => {
  const api = {
    alerts: vi.fn(),
    alertEvents: vi.fn(),
    updateAlert: vi.fn(),
    deleteAlert: vi.fn(),
    createAlert: vi.fn(),
  };
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    api.alerts.mockReturnValue(of([alert]));
    api.alertEvents.mockReturnValue(of(events));
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
  });

  it('renders alerts and events', () => {
    const f = TestBed.createComponent(AlertsComponent);
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('[data-test="alert-row"]')?.textContent).toContain('Low');
    expect(el.querySelector('[data-test="event"]')?.textContent).toContain('Low');
  });

  it('toggle sends PATCH with active only', () => {
    api.updateAlert.mockReturnValue(of({ ...alert, active: false }));
    const f = TestBed.createComponent(AlertsComponent);
    f.detectChanges();
    f.componentInstance.toggle(alert as never, false);
    expect(api.updateAlert).toHaveBeenCalledWith('a1', { active: false });
  });

  it('delete only calls the API after confirmation', () => {
    api.deleteAlert.mockReturnValue(of(undefined));
    const f = TestBed.createComponent(AlertsComponent);
    f.detectChanges();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    f.componentInstance.remove(alert as never);
    expect(api.deleteAlert).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    f.componentInstance.remove(alert as never);
    expect(api.deleteAlert).toHaveBeenCalledWith('a1');
    confirm.mockRestore();
  });

  it('opens the dialog to create and posts the result', () => {
    api.createAlert.mockReturnValue(of(alert));
    const open = vi.fn().mockReturnValue({ afterClosed: () => of({ name: 'N', direction: 'ABOVE', thresholdCt: 3 }) });
    TestBed.overrideProvider(MatDialog, { useValue: { open } });
    const f = TestBed.createComponent(AlertsComponent);
    f.detectChanges();
    f.componentInstance.openDialog();
    expect(api.createAlert).toHaveBeenCalledWith({ name: 'N', direction: 'ABOVE', thresholdCt: 3 });
  });
});
