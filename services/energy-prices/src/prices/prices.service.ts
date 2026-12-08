import { Inject, Injectable } from '@nestjs/common';
import type { PricePointDto, PriceStatsDto } from '@energy/shared-types';
import { DateTime } from 'luxon';
import { CLOCK, type Clock } from '../common/clock.js';
import { PrismaService } from '../prisma/prisma.service.js';

const TZ = 'Europe/Vienna';

@Injectable()
export class PricesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Slots with from <= startsAt < to, ascending. */
  async range(from: Date, to: Date): Promise<PricePointDto[]> {
    const rows = await this.prisma.pricePoint.findMany({
      where: { startsAt: { gte: from, lt: to } },
      orderBy: { startsAt: 'asc' },
    });
    return rows.map((r) => ({
      startsAt: r.startsAt.toISOString(),
      valueCtKwh: Number(r.valueCtKwh),
    }));
  }

  /** Vienna today 00:00 up to the day after tomorrow 00:00. */
  today(): Promise<PricePointDto[]> {
    const start = DateTime.fromJSDate(this.clock(), { zone: TZ }).startOf(
      'day',
    );
    return this.range(start.toJSDate(), start.plus({ days: 2 }).toJSDate());
  }

  async stats(from: Date, to: Date): Promise<PriceStatsDto[]> {
    const rows = await this.prisma.$queryRaw<
      { day: string; avg: number; min: number; max: number }[]
    >`
      SELECT to_char(date_trunc('day', "startsAt" AT TIME ZONE 'Europe/Vienna'), 'YYYY-MM-DD') AS day,
             ROUND(AVG("valueCtKwh"), 3)::float8 AS avg,
             MIN("valueCtKwh")::float8 AS min,
             MAX("valueCtKwh")::float8 AS max
      FROM "PricePoint"
      WHERE "startsAt" >= ${from} AND "startsAt" < ${to}
      GROUP BY 1
      ORDER BY 1`;
    return rows.map((r) => ({
      day: r.day,
      avg: Number(r.avg),
      min: Number(r.min),
      max: Number(r.max),
    }));
  }
}
