import { Injectable, NotFoundException } from '@nestjs/common';
import type { AlertDto, AlertEventDto } from '@energy/shared-types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AlertEvaluationService } from './alert-evaluation.service.js';
import type { CreateAlertDto } from './dto/create-alert.dto.js';
import type { UpdateAlertDto } from './dto/update-alert.dto.js';

interface AlertRow {
  id: string;
  name: string;
  direction: 'BELOW' | 'ABOVE';
  thresholdCt: { toNumber(): number };
  active: boolean;
  createdAt: Date;
}

const toDto = (a: AlertRow): AlertDto => ({
  id: a.id,
  name: a.name,
  direction: a.direction,
  thresholdCt: a.thresholdCt.toNumber(),
  active: a.active,
  createdAt: a.createdAt.toISOString(),
});

@Injectable()
export class AlertsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly evaluation: AlertEvaluationService,
  ) {}

  async list(userId: string): Promise<AlertDto[]> {
    const rows = await this.prisma.alert.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toDto);
  }

  async get(userId: string, id: string): Promise<AlertDto> {
    const row = await this.prisma.alert.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Alert not found');
    return toDto(row);
  }

  async create(userId: string, dto: CreateAlertDto): Promise<AlertDto> {
    const row = await this.prisma.alert.create({
      data: {
        userId,
        name: dto.name,
        direction: dto.direction,
        thresholdCt: dto.thresholdCt,
        active: dto.active ?? true,
      },
    });
    await this.evaluation.evaluateAlert(row.id);
    return toDto(row);
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateAlertDto,
  ): Promise<AlertDto> {
    await this.get(userId, id);
    const row = await this.prisma.alert.update({
      where: { id },
      data: {
        name: dto.name,
        direction: dto.direction,
        thresholdCt: dto.thresholdCt,
        active: dto.active,
      },
    });
    if (row.active) await this.evaluation.evaluateAlert(row.id);
    return toDto(row);
  }

  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.alert.deleteMany({
      where: { id, userId },
    });
    if (count === 0) throw new NotFoundException('Alert not found');
  }

  async events(userId: string, limit: number): Promise<AlertEventDto[]> {
    const rows = await this.prisma.alertEvent.findMany({
      where: { alert: { userId } },
      include: { alert: { select: { name: true } } },
      orderBy: [{ triggeredAt: 'desc' }, { slotStartsAt: 'asc' }, { id: 'asc' }],
      take: limit,
    });
    return rows.map((e) => ({
      id: e.id,
      alertId: e.alertId,
      alertName: e.alert.name,
      slotStartsAt: e.slotStartsAt.toISOString(),
      valueCtKwh: e.valueCtKwh.toNumber(),
      triggeredAt: e.triggeredAt.toISOString(),
    }));
  }
}
