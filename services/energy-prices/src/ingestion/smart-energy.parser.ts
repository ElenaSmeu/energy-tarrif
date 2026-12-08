export interface ParsedPrices {
  tariff: string;
  intervalMin: number;
  points: { startsAt: Date; valueCtKwh: number }[];
}

export class SmartEnergyFormatError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'SmartEnergyFormatError';
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseSmartEnergyResponse(raw: unknown): ParsedPrices {
  if (!isRecord(raw)) {
    throw new SmartEnergyFormatError('Response is not an object');
  }
  const { tariff, interval, data } = raw;
  if (typeof tariff !== 'string' || tariff.length === 0) {
    throw new SmartEnergyFormatError('Missing or invalid tariff');
  }
  if (
    typeof interval !== 'number' ||
    !Number.isFinite(interval) ||
    interval <= 0
  ) {
    throw new SmartEnergyFormatError('Missing or invalid interval');
  }
  if (!Array.isArray(data)) {
    throw new SmartEnergyFormatError('Missing data array');
  }
  if (data.length === 0) {
    throw new SmartEnergyFormatError('Price data is empty');
  }

  const points = data.map((item: unknown, i: number) => {
    if (!isRecord(item)) {
      throw new SmartEnergyFormatError(`Item ${i} is not an object`);
    }
    const { date, value } = item;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new SmartEnergyFormatError(`Item ${i} has non-numeric value`);
    }
    const startsAt = typeof date === 'string' ? new Date(date) : new Date(NaN);
    if (Number.isNaN(startsAt.getTime())) {
      throw new SmartEnergyFormatError(`Item ${i} has unparseable date`);
    }
    return { startsAt, valueCtKwh: value };
  });

  return { tariff, intervalMin: interval, points };
}
