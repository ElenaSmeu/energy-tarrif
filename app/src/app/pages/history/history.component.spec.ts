import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { HistoryComponent, buildHistoryOptions } from './history.component';
import { ApiService } from '../../core/api.service';

describe('HistoryComponent', () => {
  const api = { priceStats: vi.fn() };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T10:00:00Z'));
    api.priceStats.mockReset().mockReturnValue(of([]));
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
  });
  afterEach(() => vi.useRealTimers());

  it('band uses stackStrategy all so negative min renders min..max', () => {
    const o = buildHistoryOptions([{ day: '2026-12-02', avg: 3, min: -5, max: 12 }]) as {
      series: { stack?: string; stackStrategy?: string; data: number[] }[];
    };
    const band = o.series.filter((s) => s.stack === 'band');
    expect(band).toHaveLength(2);
    expect(band.map((s) => s.stackStrategy)).toEqual(['all', 'all']);
    expect(band[0]!.data).toEqual([-5]);
    expect(band[1]!.data).toEqual([17]);
  });

  it('defaults to the last 30 Vienna days and requests them', () => {
    const c = TestBed.createComponent(HistoryComponent).componentInstance;
    expect(c.to()).toBe('2026-12-02');
    expect(c.from()).toBe('2026-11-03');
    expect(api.priceStats).toHaveBeenCalledWith('2026-11-02T23:00:00.000Z', '2026-12-02T23:00:00.000Z');
  });

  it('rejects from after to, and ranges over the limit, without a request', () => {
    const c = TestBed.createComponent(HistoryComponent).componentInstance;
    api.priceStats.mockClear();
    c.from.set('2026-12-05');
    c.to.set('2026-12-01');
    expect(c.rangeError()).toBeTruthy();
    c.load();
    c.from.set('2025-01-01');
    c.to.set('2026-12-01');
    expect(c.rangeError()).toBeTruthy();
    c.load();
    expect(api.priceStats).not.toHaveBeenCalled();
  });

  it('uses Vienna midnights across the 2026-10-25 DST change', () => {
    const c = TestBed.createComponent(HistoryComponent).componentInstance;
    api.priceStats.mockClear();
    c.from.set('2026-10-24');
    c.to.set('2026-10-25');
    c.load();
    // 24 Oct 00:00 CEST = 23 Oct 22:00Z; 26 Oct 00:00 CET = 25 Oct 23:00Z
    expect(api.priceStats).toHaveBeenCalledWith('2026-10-23T22:00:00.000Z', '2026-10-25T23:00:00.000Z');
  });
});
