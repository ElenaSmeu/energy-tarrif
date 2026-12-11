import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ApplianceDto, RecommendationDto } from '@energy/shared-types';
import { DateTime } from 'luxon';
import { CLOCK, type Clock } from '../common/clock.js';
import { FILE_STORE, type FileStore } from '../manuals/ports.js';
import { FreshnessService } from '../ingestion/freshness.service.js';
import { PricesService } from '../prices/prices.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { findCheapestWindow } from './cheapest-window.js';
import type { CreateApplianceDto } from './dto/create-appliance.dto.js';
import type { UpdateApplianceDto } from './dto/update-appliance.dto.js';
import { resolveWindow, windowLengthMin } from './resolve-window.js';

const TZ = 'Europe/Vienna';
const SLOT_MS = 15 * 60_000;

interface ApplianceRow {
  id: string;
  name: string;
  durationMin: number;
  powerKw: { toNumber(): number };
  earliestStart: string;
  latestEnd: string;
  selectedProgramId: string | null;
  cyclesPerWeek: number;
  _count?: { documents: number };
}

/** Include for appliance queries so `toDto` can report `hasManual`. */
export const WITH_DOC_COUNT = { _count: { select: { documents: true } } };

export const toDto = (a: ApplianceRow): ApplianceDto => ({
  id: a.id,
  name: a.name,
  durationMin: a.durationMin,
  powerKw: a.powerKw.toNumber(),
  earliestStart: a.earliestStart,
  latestEnd: a.latestEnd,
  selectedProgramId: a.selectedProgramId,
  cyclesPerWeek: a.cyclesPerWeek,
  hasManual: (a._count?.documents ?? 0) > 0,
});

function assertFits(d: number, s: string, e: string): void {
  if (d > windowLengthMin(s, e)) {
    throw new BadRequestException(
      'durationMin must not exceed the length of the allowed window',
    );
  }
}

@Injectable()
export class AppliancesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly prices: PricesService,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly freshness: FreshnessService,
    @Inject(FILE_STORE) private readonly files: FileStore,
  ) {}

  private readonly logger = new Logger(AppliancesService.name);

  async list(userId: string): Promise<ApplianceDto[]> {
    const rows = await this.prisma.appliance.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      include: WITH_DOC_COUNT,
    });
    return rows.map(toDto);
  }

  private async find(userId: string, id: string): Promise<ApplianceRow> {
    const row = await this.prisma.appliance.findFirst({
      where: { id, userId },
      include: WITH_DOC_COUNT,
    });
    if (!row) throw new NotFoundException('Appliance not found');
    return row;
  }

  async get(userId: string, id: string): Promise<ApplianceDto> {
    return toDto(await this.find(userId, id));
  }

  async create(userId: string, dto: CreateApplianceDto): Promise<ApplianceDto> {
    assertFits(dto.durationMin, dto.earliestStart, dto.latestEnd);
    const row = await this.prisma.appliance.create({
      data: {
        userId,
        name: dto.name,
        durationMin: dto.durationMin,
        powerKw: dto.powerKw,
        earliestStart: dto.earliestStart,
        latestEnd: dto.latestEnd,
      },
      include: WITH_DOC_COUNT,
    });
    return toDto(row);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateApplianceDto,
  ): Promise<ApplianceDto> {
    const cur = await this.find(userId, id);
    assertFits(
      dto.durationMin ?? cur.durationMin,
      dto.earliestStart ?? cur.earliestStart,
      dto.latestEnd ?? cur.latestEnd,
    );
    const row = await this.prisma.appliance.update({
      where: { id },
      data: {
        name: dto.name,
        durationMin: dto.durationMin,
        powerKw: dto.powerKw,
        earliestStart: dto.earliestStart,
        latestEnd: dto.latestEnd,
        cyclesPerWeek: dto.cyclesPerWeek,
      },
      include: WITH_DOC_COUNT,
    });
    return toDto(row);
  }

  async remove(userId: string, id: string): Promise<void> {
    const docs = await this.prisma.manualDocument.findMany({
      where: { applianceId: id, appliance: { userId } },
      select: { fileKey: true },
    });
    const { count } = await this.prisma.appliance.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw new NotFoundException('Appliance not found');
    // Best effort: a failed file delete must not fail the request.
    for (const d of docs) {
      await this.files.delete(d.fileKey).catch((err: unknown) => {
        this.logger.warn(`Could not delete manual file: ${String(err)}`);
      });
    }
  }

  async recommend(
    userId: string,
    id: string,
    date?: string,
  ): Promise<RecommendationDto> {
    const a = await this.find(userId, id);
    await this.freshness.ensureFresh();
    const day =
      date ??
      DateTime.fromJSDate(this.clock(), { zone: TZ }).toFormat('yyyy-MM-dd');
    const window = resolveWindow(day, a.earliestStart, a.latestEnd);
    const end = window.end;
    // Never recommend the past: clamp start to now, rounded up to the next 15-minute boundary.
    const nowMs = this.clock().getTime();
    const clampedMs = Math.ceil(nowMs / SLOT_MS) * SLOT_MS;
    const start =
      window.start.getTime() < clampedMs ? new Date(clampedMs) : window.start;
    if (
      start !== window.start &&
      end.getTime() - start.getTime() < a.durationMin * 60_000
    ) {
      throw new ConflictException(
        `Allowed window for ${day} has already passed`,
      );
    }
    const points = await this.prices.range(start, end);
    const best = findCheapestWindow(
      points.map((p) => ({
        startsAt: new Date(p.startsAt),
        valueCtKwh: p.valueCtKwh,
      })),
      a.durationMin,
      a.powerKw.toNumber(),
      start,
      end,
    );
    if (!best) {
      throw new ConflictException(`Prices not yet available for ${day}`);
    }
    return {
      startsAt: best.startsAt.toISOString(),
      endsAt: best.endsAt.toISOString(),
      avgCtKwh: best.avgCtKwh,
      estimatedCostCt: best.estimatedCostCt,
    };
  }
}
