import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { DashboardComponent } from './dashboard.component';
import { PriceChartComponent } from '../../shared/price-chart/price-chart.component';
import { ApiService } from '../../core/api.service';

@Component({ selector: 'app-price-chart', template: '' })
class StubChart {
  readonly points = input<unknown>();
  readonly highlight = input<unknown>();
}

describe('DashboardComponent clock', () => {
  afterEach(() => vi.useRealTimers());

  it('updates the current price after time passes a slot boundary', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T10:05:00Z'));
    const api = {
      alertEvents: () => of([]),
      priceRange: () =>
        of([
          { startsAt: '2026-12-02T10:00:00.000Z', valueCtKwh: 11 },
          { startsAt: '2026-12-02T10:15:00.000Z', valueCtKwh: 22 },
        ]),
    };
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
    TestBed.overrideComponent(DashboardComponent, {
      remove: { imports: [PriceChartComponent] },
      add: { imports: [StubChart] },
    });
    const f = TestBed.createComponent(DashboardComponent);
    f.detectChanges();
    const el = () => f.nativeElement.querySelector('[data-test="current"]').textContent.trim();
    expect(el()).toBe('11');

    vi.advanceTimersByTime(11 * 60_000);
    f.detectChanges();
    expect(el()).toBe('22');
    f.destroy();
  });
});
