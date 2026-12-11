import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  ApplianceDto,
  ApplianceProgramDto,
  ProgramCostDto,
  RecommendationDto,
} from '@energy/shared-types';
import { DateTime } from 'luxon';
import { toDto, WITH_DOC_COUNT } from '../appliances/appliances.service.js';
import { findCheapestWindow } from '../appliances/cheapest-window.js';
import {
  resolveWindow,
  windowLengthMin,
} from '../appliances/resolve-window.js';
import { CLOCK, type Clock } from '../common/clock.js';
import type { Slot } from '../common/slot.js';
import { FreshnessService } from '../ingestion/freshness.service.js';
import { PricesService } from '../prices/prices.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateProgramDto } from './dto/update-program.dto.js';
import { isComplete, programToDto } from './manual-dto.js';
import type { EstimateCostArgs } from './ports.js';
import {
  monthlyCostCt,
  nextSlotStart,
  programLoad,
  runCostCt,
} from './program-cost.js';

const TZ = 'Europe/Vienna';
const MONTH_BASIS_DAYS = 30;

interface Window {
  earliestStart: string;
  latestEnd: string;
}

export interface CostEstimate {
  costCt: number | null;
  startsAt: string | null;
  endsAt: string | null;
  billedMin: number;
  powerKw: number;
}

/** Program editing/selection and deterministic cost predictions (no LLM). */
@Injectable()
export class ProgramsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly prices: PricesService,
    private readonly freshness: FreshnessService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  private async appliance(userId: string, id: string) {
    const a = await this.prisma.appliance.findFirst({ where: { id, userId } });
    if (!a) throw new NotFoundException('Appliance not found');
    return a;
  }

  private async program(applianceId: string, programId: string) {
    const p = await this.prisma.applianceProgram.findFirst({
      where: { id: programId, applianceId },
    });
    if (!p) throw new NotFoundException('Program not found');
    return p;
  }

  async list(
    userId: string,
    applianceId: string,
  ): Promise<ApplianceProgramDto[]> {
    await this.appliance(userId, applianceId);
    const rows = await this.prisma.applianceProgram.findMany({
      where: { applianceId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(programToDto);
  }

  async update(
    userId: string,
    applianceId: string,
    programId: string,
    dto: UpdateProgramDto,
  ): Promise<ApplianceProgramDto> {
    const a = await this.appliance(userId, applianceId);
    await this.program(applianceId, programId);
    const p = await this.prisma.applianceProgram.update({
      where: { id: programId },
      data: {
        name: dto.name,
        energyKwh: dto.energyKwh,
        durationMin: dto.durationMin,
        origin: 'USER',
      },
    });
    if (a.selectedProgramId === p.id && isComplete(p)) {
      await this.applyLoad(a, p.energyKwh!.toNumber(), p.durationMin!, false);
    }
    return programToDto(p);
  }

  async select(
    userId: string,
    applianceId: string,
    programId: string,
  ): Promise<ApplianceDto> {
    const a = await this.appliance(userId, applianceId);
    const p = await this.program(applianceId, programId);
    if (!isComplete(p)) {
      throw new BadRequestException(
        'This program has no energy or duration yet; fill them in first',
      );
    }
    await this.prisma.appliance.update({
      where: { id: applianceId },
      data: { selectedProgramId: p.id },
    });
    await this.applyLoad(a, p.energyKwh!.toNumber(), p.durationMin!, true);
    const row = await this.prisma.appliance.findUniqueOrThrow({
      where: { id: applianceId },
      include: WITH_DOC_COUNT,
    });
    return toDto(row);
  }

  /** Sets the appliance's run to the program's billed duration and flat power. */
  private async applyLoad(
    a: { id: string } & Window,
    energyKwh: number,
    durationMin: number,
    strict: boolean,
  ): Promise<void> {
    const load = programLoad(energyKwh, durationMin);
    if (load.billedMin > windowLengthMin(a.earliestStart, a.latestEnd)) {
      if (strict) {
        throw new BadRequestException(
          'Program is longer than the allowed window',
        );
      }
      return;
    }
    await this.prisma.appliance.update({
      where: { id: a.id },
      data: { durationMin: load.billedMin, powerKw: load.powerKw },
    });
  }

  async costs(
    userId: string,
    applianceId: string,
    date?: string,
  ): Promise<ProgramCostDto[]> {
    const a = await this.appliance(userId, applianceId);
    await this.freshness.ensureFresh();
    const programs = await this.prisma.applianceProgram.findMany({
      where: { applianceId },
      orderBy: { createdAt: 'asc' },
    });
    const now = this.clock();
    const today = DateTime.fromJSDate(now, { zone: TZ }).startOf('day');
    const day = date ?? today.toFormat('yyyy-MM-dd');
    const target = resolveWindow(day, a.earliestStart, a.latestEnd);
    const from = today.minus({ days: MONTH_BASIS_DAYS }).toJSDate();
    const to = new Date(
      Math.max(target.end.getTime(), today.plus({ days: 2 }).toMillis()),
    );
    const slots = await this.slots(from, to);
    const pastDays = Array.from({ length: MONTH_BASIS_DAYS }, (_, i) =>
      today.minus({ days: MONTH_BASIS_DAYS - i }).toFormat('yyyy-MM-dd'),
    );

    return programs.map((p) => {
      if (!isComplete(p)) {
        return {
          programId: p.id,
          nowCt: null,
          cheapest: null,
          monthlyCt: null,
          basisDays: 0,
        };
      }
      const { billedMin, powerKw } = programLoad(
        p.energyKwh!.toNumber(),
        p.durationMin!,
      );
      const daily = pastDays
        .map((d) => {
          const w = resolveWindow(d, a.earliestStart, a.latestEnd);
          return findCheapestWindow(slots, billedMin, powerKw, w.start, w.end);
        })
        .filter((w) => w !== null)
        .map((w) => w.estimatedCostCt);
      return {
        programId: p.id,
        nowCt: runCostCt(slots, nextSlotStart(now), billedMin, powerKw),
        cheapest: this.cheapest(slots, target, now, billedMin, powerKw),
        ...monthlyCostCt(daily, a.cyclesPerWeek),
      };
    });
  }

  /** Cheapest run inside the window, never in the past; null when none fits. */
  private cheapest(
    slots: Slot[],
    window: { start: Date; end: Date },
    now: Date,
    billedMin: number,
    powerKw: number,
  ): RecommendationDto | null {
    const clamped = nextSlotStart(now);
    const start = window.start < clamped ? clamped : window.start;
    const best = findCheapestWindow(
      slots,
      billedMin,
      powerKw,
      start,
      window.end,
    );
    return best
      ? {
          startsAt: best.startsAt.toISOString(),
          endsAt: best.endsAt.toISOString(),
          avgCtKwh: best.avgCtKwh,
          estimatedCostCt: best.estimatedCostCt,
        }
      : null;
  }

  private async slots(from: Date, to: Date): Promise<Slot[]> {
    return (await this.prices.range(from, to)).map((p) => ({
      startsAt: new Date(p.startsAt),
      valueCtKwh: p.valueCtKwh,
    }));
  }

  /** For the chat tool: cost of a program (or kWh + minutes) at a start time or the cheapest slot. */
  async estimateCost(
    userId: string,
    applianceId: string,
    args: EstimateCostArgs,
  ): Promise<CostEstimate> {
    const a = await this.appliance(userId, applianceId);
    let energyKwh: number;
    let durationMin: number;
    if (args.programId) {
      const p = await this.program(applianceId, args.programId);
      if (!isComplete(p)) {
        throw new BadRequestException(
          'Program has no energy or duration in the manual',
        );
      }
      energyKwh = p.energyKwh!.toNumber();
      durationMin = p.durationMin!;
    } else if (
      args.energyKwh !== undefined &&
      args.durationMin !== undefined &&
      args.durationMin > 0
    ) {
      energyKwh = args.energyKwh;
      durationMin = args.durationMin;
    } else {
      throw new BadRequestException(
        'Give programId, or energyKwh and durationMin',
      );
    }
    const { billedMin, powerKw } = programLoad(energyKwh, durationMin);
    const now = this.clock();

    if (args.startAt) {
      const at = new Date(args.startAt);
      if (Number.isNaN(at.getTime()))
        throw new BadRequestException('startAt must be an ISO time');
      const start = nextSlotStart(at);
      const end = new Date(start.getTime() + billedMin * 60_000);
      const slots = await this.slots(start, end);
      return {
        costCt: runCostCt(slots, start, billedMin, powerKw),
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
        billedMin,
        powerKw,
      };
    }

    const day =
      args.date ??
      DateTime.fromJSDate(now, { zone: TZ }).toFormat('yyyy-MM-dd');
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !DateTime.fromISO(day, { zone: TZ }).isValid
    ) {
      throw new BadRequestException('date must be YYYY-MM-DD');
    }
    await this.freshness.ensureFresh();
    const window = resolveWindow(day, a.earliestStart, a.latestEnd);
    const best = this.cheapest(
      await this.slots(window.start, window.end),
      window,
      now,
      billedMin,
      powerKw,
    );
    return {
      costCt: best?.estimatedCostCt ?? null,
      startsAt: best?.startsAt ?? null,
      endsAt: best?.endsAt ?? null,
      billedMin,
      powerKw,
    };
  }
}
