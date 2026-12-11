import { ApiTags } from '@nestjs/swagger';
import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import type { PricePointDto, PriceStatsDto } from '@energy/shared-types';
import { FreshnessService } from '../ingestion/freshness.service.js';
import { Public } from '../auth/public.decorator.js';
import { PriceRangeQuery } from './dto/price-range.query.js';
import { PricesService } from './prices.service.js';

const DAY_MS = 86_400_000;

function assertRange(q: PriceRangeQuery, maxDays: number): void {
  if (q.to.getTime() <= q.from.getTime()) {
    throw new BadRequestException('"to" must be after "from"');
  }
  if (q.to.getTime() - q.from.getTime() > maxDays * DAY_MS) {
    throw new BadRequestException(`Range must not exceed ${maxDays} days`);
  }
}

@Public()
@ApiTags('prices')
@Controller('prices')
export class PricesController {
  constructor(
    private readonly prices: PricesService,
    private readonly freshness: FreshnessService,
  ) {}

  @Get()
  range(@Query() q: PriceRangeQuery): Promise<PricePointDto[]> {
    assertRange(q, 31);
    return this.prices.range(q.from, q.to);
  }

  // Declared before any `:param` routes; literal paths only.
  @Get('today')
  async today(): Promise<PricePointDto[]> {
    await this.freshness.ensureFresh();
    return this.prices.today();
  }

  @Get('stats')
  stats(@Query() q: PriceRangeQuery): Promise<PriceStatsDto[]> {
    assertRange(q, 366);
    return this.prices.stats(q.from, q.to);
  }
}
