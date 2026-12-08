import { viennaDateKey, viennaDayStart } from './vienna-time';

describe('vienna-time', () => {
  it('winter midnight is 23:00Z the day before', () => {
    expect(viennaDayStart(new Date('2026-12-02T10:00:00Z')).toISOString()).toBe('2026-12-01T23:00:00.000Z');
  });
  it('summer midnight is 22:00Z the day before', () => {
    expect(viennaDayStart(new Date('2026-07-02T10:00:00Z')).toISOString()).toBe('2026-07-01T22:00:00.000Z');
  });
  it('handles the DST change day (2026-03-29) and offsets', () => {
    expect(viennaDayStart(new Date('2026-03-29T12:00:00Z')).toISOString()).toBe('2026-03-28T23:00:00.000Z');
    expect(viennaDayStart(new Date('2026-03-29T12:00:00Z'), 1).toISOString()).toBe('2026-03-29T22:00:00.000Z');
  });
  it('date key uses Vienna day', () => {
    expect(viennaDateKey(new Date('2026-12-02T23:30:00Z'))).toBe('2026-12-03');
  });
});
