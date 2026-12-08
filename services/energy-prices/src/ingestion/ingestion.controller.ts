import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Controller, Get, Post } from '@nestjs/common';
import type { IngestionRunDto } from '@energy/shared-types';
import { PrismaService } from '../prisma/prisma.service.js';
import { IngestionService, type IngestionResult } from './ingestion.service.js';

@ApiTags('ingestion')
@ApiBearerAuth()
@Controller('ingestion')
export class IngestionController {
  constructor(
    private readonly ingestion: IngestionService,
    private readonly prisma: PrismaService,
  ) {}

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
