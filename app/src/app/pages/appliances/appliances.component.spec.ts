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

const appliance = {
  id: 'p1',
  name: 'Dishwasher',
  durationMin: 120,
  powerKw: 1,
  earliestStart: '00:00',
  latestEnd: '06:00',
  selectedProgramId: null,
  cyclesPerWeek: 3,
  hasManual: false,
};

describe('AppliancesComponent', () => {
  const api = {
    appliances: vi.fn(),
    recommendation: vi.fn(),
    priceRange: vi.fn(),
    createAppliance: vi.fn(),
    updateAppliance: vi.fn(),
    deleteAppliance: vi.fn(),
    features: vi.fn(),
    programs: vi.fn(),
    programCosts: vi.fn(),
    manuals: vi.fn(),
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
    Object.values(api).forEach((f) => f.mockReset());
    api.appliances.mockReturnValue(of([appliance]));
    api.features.mockReturnValue(of({ ai: true, aiAllowed: false, uploadMode: 'local' }));
    api.programs.mockReturnValue(of([]));
    api.programCosts.mockReturnValue(of([]));
    api.manuals.mockReturnValue(of([]));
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

  it('hides "Import from manual" unless AI is allowed', () => {
    api.recommendation.mockReturnValue(of(undefined));
    const f = TestBed.createComponent(AppliancesComponent);
    f.detectChanges();
    expect(f.nativeElement.querySelector('[data-test="import"]')).toBeNull();
  });

  it('shows "Import from manual" for allowed users', () => {
    api.features.mockReturnValue(of({ ai: true, aiAllowed: true, uploadMode: 'local' }));
    api.recommendation.mockReturnValue(of(undefined));
    const f = TestBed.createComponent(AppliancesComponent);
    f.detectChanges();
    expect(f.nativeElement.querySelector('[data-test="import"]')).toBeTruthy();
  });

  it('shows the programs table for appliances with a manual', () => {
    api.appliances.mockReturnValue(of([{ ...appliance, hasManual: true }]));
    api.recommendation.mockReturnValue(of(undefined));
    api.programs.mockReturnValue(
      of([{ id: 'eco', name: 'Eco 50°', energyKwh: 0.85, durationMin: 220, sourcePages: [3], quote: '', origin: 'EXTRACTED', complete: true }]),
    );
    api.manuals.mockReturnValue(of([{ id: 'd1', filename: 'm.pdf', pageCount: 4, status: 'READY', error: null, createdAt: '' }]));
    const f = TestBed.createComponent(AppliancesComponent);
    f.detectChanges();
    expect(api.programs).toHaveBeenCalledWith('p1');
    expect(f.nativeElement.querySelector('app-programs-table')).toBeTruthy();
  });

  it('shows "Ask the manual" only on cards with a manual when AI is allowed', () => {
    api.features.mockReturnValue(of({ ai: true, aiAllowed: true, uploadMode: 'local' }));
    api.appliances.mockReturnValue(of([appliance, { ...appliance, id: 'p2', hasManual: true }]));
    api.recommendation.mockReturnValue(of(undefined));
    const f = TestBed.createComponent(AppliancesComponent);
    f.detectChanges();
    expect(f.nativeElement.querySelectorAll('[data-test="ask"]').length).toBe(1);
  });

  it('hides "Ask the manual" when AI is not allowed', () => {
    api.appliances.mockReturnValue(of([{ ...appliance, hasManual: true }]));
    api.recommendation.mockReturnValue(of(undefined));
    const f = TestBed.createComponent(AppliancesComponent);
    f.detectChanges();
    expect(f.nativeElement.querySelector('[data-test="ask"]')).toBeNull();
  });
});
