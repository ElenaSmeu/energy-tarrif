import { validateExtraction } from './extraction.js';
import type { ExtractionChunk, RawExtraction } from './ports.js';

const chunks: ExtractionChunk[] = [
  { id: 'c1', page: 3, text: 'Eco 50° 0,85 3:40' },
  { id: 'c2', page: 4, text: 'Standby power: 0,5 W' },
];

const program = (
  over: Partial<RawExtraction['programs'][number]>,
): RawExtraction['programs'][number] => ({
  name: 'Eco 50°',
  energyKwh: 0.85,
  durationMin: 220,
  sourceChunkIds: ['c1'],
  quote: 'Eco 50° 0,85 3:40',
  ...over,
});

const raw = (over: Partial<RawExtraction>): RawExtraction => ({
  applianceType: 'dishwasher',
  programs: [],
  standbyW: null,
  ratedPowerKw: null,
  notes: [],
  ...over,
});

describe('validateExtraction', () => {
  it('drops unknown chunk ids but keeps the program', () => {
    const v = validateExtraction(
      raw({ programs: [program({ sourceChunkIds: ['c1', 'zz'] })] }),
      chunks,
    );
    expect(v.programs[0]).toMatchObject({
      energyKwh: 0.85,
      durationMin: 220,
      sourcePages: [3],
      complete: true,
    });
  });

  it('blanks values of a program with no valid source', () => {
    const v = validateExtraction(
      raw({ programs: [program({ sourceChunkIds: ['zz'] })] }),
      chunks,
    );
    expect(v.programs[0]).toMatchObject({
      energyKwh: null,
      durationMin: null,
      sourcePages: [],
      complete: false,
    });
  });

  it('rejects negative and non-finite numbers', () => {
    const v = validateExtraction(
      raw({
        programs: [
          program({ energyKwh: -1 }),
          program({ name: 'Quick', durationMin: Number.NaN }),
        ],
      }),
      chunks,
    );
    expect(v.programs[0]).toMatchObject({ energyKwh: null, complete: false });
    expect(v.programs[1]).toMatchObject({ durationMin: null, complete: false });
  });

  it('marks a zero duration incomplete', () => {
    const v = validateExtraction(
      raw({ programs: [program({ durationMin: 0 })] }),
      chunks,
    );
    expect(v.programs[0].complete).toBe(false);
  });

  it('collects pages across chunks', () => {
    const v = validateExtraction(
      raw({ programs: [program({ sourceChunkIds: ['c2', 'c1', 'c1'] })] }),
      chunks,
    );
    expect(v.programs[0].sourcePages).toEqual([3, 4]);
  });

  it('keeps the first of duplicate names (case-insensitive)', () => {
    const v = validateExtraction(
      raw({
        programs: [program({}), program({ name: 'eco 50°', energyKwh: 9 })],
      }),
      chunks,
    );
    expect(v.programs).toHaveLength(1);
    expect(v.programs[0].energyKwh).toBe(0.85);
  });

  it('drops standby and rated power without a valid source', () => {
    const v = validateExtraction(
      raw({
        standbyW: { value: 0.5, sourceChunkIds: ['zz'] },
        ratedPowerKw: { value: 2, sourceChunkIds: ['c2'] },
      }),
      chunks,
    );
    expect(v.standbyW).toBeNull();
    expect(v.ratedPowerKw).toEqual({ value: 2, pages: [4] });
  });

  it('rounds durations to whole minutes', () => {
    const v = validateExtraction(
      raw({ programs: [program({ durationMin: 219.6 })] }),
      chunks,
    );
    expect(v.programs[0].durationMin).toBe(220);
  });
});
