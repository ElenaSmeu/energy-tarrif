import type {
  ApplianceProgramDto,
  ManualDocumentDto,
} from '@energy/shared-types';

interface ProgramRow {
  id: string;
  name: string;
  energyKwh: { toNumber(): number } | null;
  durationMin: number | null;
  sourcePages: number[];
  quote: string;
  origin: 'EXTRACTED' | 'USER';
}

export const isComplete = (p: {
  energyKwh: { toNumber(): number } | null;
  durationMin: number | null;
}): boolean =>
  p.energyKwh !== null && p.durationMin !== null && p.durationMin > 0;

export const programToDto = (p: ProgramRow): ApplianceProgramDto => ({
  id: p.id,
  name: p.name,
  energyKwh: p.energyKwh?.toNumber() ?? null,
  durationMin: p.durationMin,
  sourcePages: p.sourcePages,
  quote: p.quote,
  origin: p.origin,
  complete: isComplete(p),
});

export const documentToDto = (d: {
  id: string;
  filename: string;
  pageCount: number;
  status: 'PROCESSING' | 'READY' | 'FAILED';
  error: string | null;
  createdAt: Date;
}): ManualDocumentDto => ({
  id: d.id,
  filename: d.filename,
  pageCount: d.pageCount,
  status: d.status,
  error: d.error,
  createdAt: d.createdAt.toISOString(),
});
