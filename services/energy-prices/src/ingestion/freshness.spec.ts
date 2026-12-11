import { shouldIngest } from './freshness.js';

const at = (iso: string) => new Date(iso);

describe('shouldIngest', () => {
  it('is false before 17:30 Vienna', () => {
    expect(
      shouldIngest({
        now: at('2026-12-02T16:29:00Z'),
        hasTomorrow: false,
        lastRunStartedAt: null,
      }),
    ).toBe(false);
  });
  it('is true from 17:30 Vienna when tomorrow is missing and nothing ran', () => {
    expect(
      shouldIngest({
        now: at('2026-12-02T16:30:00Z'),
        hasTomorrow: false,
        lastRunStartedAt: null,
      }),
    ).toBe(true);
  });
  it('is false when tomorrow is already stored', () => {
    expect(
      shouldIngest({
        now: at('2026-12-02T16:30:00Z'),
        hasTomorrow: true,
        lastRunStartedAt: null,
      }),
    ).toBe(false);
  });
  it('throttles to one run per 15 minutes', () => {
    const now = at('2026-12-02T16:30:00Z');
    expect(
      shouldIngest({
        now,
        hasTomorrow: false,
        lastRunStartedAt: at('2026-12-02T16:20:00Z'),
      }),
    ).toBe(false);
    expect(
      shouldIngest({
        now,
        hasTomorrow: false,
        lastRunStartedAt: at('2026-12-02T16:15:00Z'),
      }),
    ).toBe(true);
  });
  it('uses summer time in July', () => {
    expect(
      shouldIngest({
        now: at('2026-07-02T15:30:00Z'),
        hasTomorrow: false,
        lastRunStartedAt: null,
      }),
    ).toBe(true);
    expect(
      shouldIngest({
        now: at('2026-07-02T15:29:00Z'),
        hasTomorrow: false,
        lastRunStartedAt: null,
      }),
    ).toBe(false);
  });
});
