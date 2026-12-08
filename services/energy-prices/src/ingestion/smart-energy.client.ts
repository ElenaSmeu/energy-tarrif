import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ParsedPrices,
  SmartEnergyFormatError,
  parseSmartEnergyResponse,
} from './smart-energy.parser.js';

const DEFAULT_URL = 'https://apis.smartenergy.at/market/v1/price';

@Injectable()
export class SmartEnergyClient {
  constructor(private readonly config: ConfigService) {}

  async fetchPrices(): Promise<ParsedPrices> {
    const url = this.config.get<string>('SMARTENERGY_URL') ?? DEFAULT_URL;
    let res: Response;
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new SmartEnergyFormatError(
        `Request to smartENERGY failed: ${msg}`,
        { cause: err },
      );
    }
    if (!res.ok) {
      throw new SmartEnergyFormatError(
        `smartENERGY responded with HTTP ${res.status}`,
      );
    }
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new SmartEnergyFormatError(
        'smartENERGY response is not valid JSON',
      );
    }
    return parseSmartEnergyResponse(body);
  }
}
