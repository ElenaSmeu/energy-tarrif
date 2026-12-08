import { Component, input } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { AppliancesComponent } from './appliances.component';
import { ApiService } from '../../core/api.service';
import { PriceChartComponent } from '../../shared/price-chart/price-chart.component';

@Component({ selector: 'app-price-chart', template: '<i data-test="chart"></i>' })
class StubChart {
  readonly points = input<unknown>();
  readonly highlight = input<unknown>();
}

const appliance = { id: 'p1', name: 'Dishwasher', durationMin: 120, powerKw: 1, earliestStart: '00:00', latestEnd: '06:00' };

describe('AppliancesComponent', () => {
  const api = {
    appliances: vi.fn(),
    recommendation: vi.fn(),
    priceRange: vi.fn(),
    createAppliance: vi.fn(),
    updateAppliance: vi.fn(),
    deleteAppliance: vi.fn(),
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
    Object.values(api).forEach((f) => f.mockReset());
    api.appliances.mockReturnValue(of([appliance]));
    api.priceRange.mockReturnValue(of([{ startsAt: '2026-12-02T00:00:00.000Z', valueCtKwh: 20 }]));
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
    TestBed.overrideComponent(AppliancesComponent, {
      remove: { imports: [PriceChartComponent] },
      add: { imports: [StubChart] },
    });
  });
  afterEach(() => vi.useRealTimers());

  const text = (f: { nativeElement: HTMLElement }, sel: string) =>
    f.nativeElement.querySelector(sel)?.textContent?.trim();

  it('shows the 409 server message inline, exactly', () => {
    api.recommendation.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 409,
            error: { statusCode: 409, message: 'Prices not yet available for 2026-12-03', error: 'Conflict' },
          }),
      ),
    );
    const f = TestBed.createComponent(AppliancesComponent);
    f.detectChanges();
    f.componentInstance.setDay('tomorrow');
    f.detectChanges();
    expect(api.recommendation).toHaveBeenLastCalledWith('p1', '2026-12-03');
    expect(text(f, '[data-test="rec-error"]')).toBe('Prices not yet available for 2026-12-03');
  });

  it('shows a generic message for other errors', () => {
    api.recommendation.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500, error: { message: 'boom' } })));
    const f = TestBed.createComponent(AppliancesComponent);
    f.detectChanges();
    expect(text(f, '[data-test="rec-error"]')).toBe('Could not load the recommendation.');
  });

  it('shows window in Vienna time, avg ct and cost in euro', () => {
    api.recommendation.mockReturnValue(
      of({ startsAt: '2026-12-02T00:00:00.000Z', endsAt: '2026-12-02T02:00:00.000Z', avgCtKwh: 27.307, estimatedCostCt: 109.2 }),
    );
    const f = TestBed.createComponent(AppliancesComponent);
    f.detectChanges();
    expect(api.recommendation).toHaveBeenCalledWith('p1', '2026-12-02');
    expect(text(f, '[data-test="rec-window"]')).toBe('01:00 - 03:00');
    expect(text(f, '[data-test="rec-avg"]')).toContain('27.307');
    expect(text(f, '[data-test="rec-cost"]')).toBe('€1.09');
    expect(f.nativeElement.querySelector('[data-test="chart"]')).toBeTruthy();
  });
});
