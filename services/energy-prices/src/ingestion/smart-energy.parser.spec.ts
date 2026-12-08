import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SmartEnergyFormatError,
  parseSmartEnergyResponse,
} from './smart-energy.parser.js';

const fixture = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '../../test/fixtures/price-2026-12-02.json'),
    'utf8',
  ),
);

describe('parseSmartEnergyResponse', () => {
  it('parses fixture', () => {
    const r = parseSmartEnergyResponse(fixture);
    expect(r.points).toHaveLength(96);
    expect(r.points[0].startsAt.toISOString()).toBe('2026-12-01T23:00:00.000Z');
    expect(r.points[0].valueCtKwh).toBe(27.374);
    expect(r.tariff).toBe('EPEXSPOTAT');
    expect(r.intervalMin).toBe(15);
  });

  it('rejects missing data array', () => {
    expect(() =>
      parseSmartEnergyResponse({ tariff: 'X', interval: 15 }),
    ).toThrow(SmartEnergyFormatError);
    expect(() => parseSmartEnergyResponse(null)).toThrow(
      SmartEnergyFormatError,
    );
  });

  it('rejects non-numeric value', () => {
    const bad = {
      ...fixture,
      data: [{ date: '2026-12-02T00:00:00+01:00', value: 'x' }],
    };
    expect(() => parseSmartEnergyResponse(bad)).toThrow(SmartEnergyFormatError);
  });

  it('rejects unparseable date', () => {
    const bad = { ...fixture, data: [{ date: 'nope', value: 1 }] };
    expect(() => parseSmartEnergyResponse(bad)).toThrow(SmartEnergyFormatError);
  });

  it('rejects empty data', () => {
    expect(() => parseSmartEnergyResponse({ ...fixture, data: [] })).toThrow(
      /empty/,
    );
    expect(() => parseSmartEnergyResponse({ ...fixture, data: [] })).toThrow(
      SmartEnergyFormatError,
    );
  });
});
