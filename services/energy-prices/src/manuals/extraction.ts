import type { ExtractionChunk, RawExtraction } from './ports.js';

export interface ValidatedProgram {
  name: string;
  energyKwh: number | null;
  durationMin: number | null;
  sourcePages: number[];
  quote: string;
  complete: boolean;
}

export interface ValidatedExtraction {
  applianceType: string | null;
  programs: ValidatedProgram[];
  standbyW: { value: number; pages: number[] } | null;
  ratedPowerKw: { value: number; pages: number[] } | null;
  notes: string[];
}

const nonNegative = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

/**
 * Enforces "no number without a source": every value must cite chunk ids that
 * were actually sent to the model. Unknown ids are dropped; a value left with
 * no valid source is discarded, so the UI shows "not found in manual".
 */
export function validateExtraction(
  raw: RawExtraction,
  chunks: ExtractionChunk[],
): ValidatedExtraction {
  const pageOf = new Map(chunks.map((c) => [c.id, c.page]));
  const pagesFor = (ids: unknown): number[] => {
    const list = Array.isArray(ids) ? ids : [];
    const pages = list
      .filter((id): id is string => typeof id === 'string' && pageOf.has(id))
      .map((id) => pageOf.get(id)!);
    return [...new Set(pages)].sort((a, b) => a - b);
  };
  const sourced = (
    v: { value: number; sourceChunkIds: string[] } | null | undefined,
  ) => {
    if (!v) return null;
    const value = nonNegative(v.value);
    const pages = pagesFor(v.sourceChunkIds);
    return value !== null && pages.length > 0 ? { value, pages } : null;
  };

  const seen = new Set<string>();
  const programs: ValidatedProgram[] = [];
  for (const p of raw.programs ?? []) {
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    const sourcePages = pagesFor(p.sourceChunkIds);
    const hasSource = sourcePages.length > 0;
    const energyKwh = hasSource ? nonNegative(p.energyKwh) : null;
    const minutes = hasSource ? nonNegative(p.durationMin) : null;
    const durationMin = minutes === null ? null : Math.round(minutes);
    programs.push({
      name,
      energyKwh,
      durationMin,
      sourcePages,
      quote: typeof p.quote === 'string' ? p.quote.slice(0, 300) : '',
      complete: energyKwh !== null && durationMin !== null && durationMin > 0,
    });
  }

  return {
    applianceType:
      typeof raw.applianceType === 'string' ? raw.applianceType : null,
    programs,
    standbyW: sourced(raw.standbyW),
    ratedPowerKw: sourced(raw.ratedPowerKw),
    notes: Array.isArray(raw.notes)
      ? raw.notes.filter((n): n is string => typeof n === 'string')
      : [],
  };
}
