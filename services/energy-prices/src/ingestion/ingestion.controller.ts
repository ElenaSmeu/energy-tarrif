import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import {
  Controller,
  Get,
  Headers,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IngestionRunDto } from '@energy/shared-types';
import { Public } from '../auth/public.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { IngestionService, type IngestionResult } from './ingestion.service.js';

@ApiTags('ingestion')
@ApiBearerAuth()
@Controller('ingestion')
export class IngestionController {
  constructor(
    private readonly ingestion: IngestionService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** Called by Vercel Cron with `Authorization: Bearer <CRON_SECRET>`. */
  @Public()
  @Get('cron')
  async cron(
    @Headers('authorization') auth?: string,
  ): Promise<Omit<IngestionResult, 'newSlots'>> {
    const secret = this.config.get<string>('CRON_SECRET');
    if (!secret) throw new ServiceUnavailableException('Cron not configured');
    const expected = Buffer.from(`Bearer ${secret}`);
    const given = Buffer.from(auth ?? '');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException();
    }
    return this.run();
  }

  @Post('run')
  async run(): Promise<Omit<IngestionResult, 'newSlots'>> {
    const { status, rowsUpserted } = await this.ingestion.run();
    return { status, rowsUpserted };
  }

  @Get('runs')
  async runs(): Promise<IngestionRunDto[]> {
    const rows = await this.prisma.ingestionRun.findMany({
      orderBy: { startedAt: 'desc' },
      take: 20,
    });
    return rows.map((r) => ({
      id: r.id,
      startedAt: r.startedAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
      status: r.status,
      rowsUpserted: r.rowsUpserted,
      error: r.error,
    }));
  }
}
