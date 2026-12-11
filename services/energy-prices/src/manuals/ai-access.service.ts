import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUserDto } from '@energy/shared-types';
import { CLOCK, type Clock } from '../common/clock.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LlmUsage } from './ports.js';

export type AiKind = 'IMPORT' | 'CHAT';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
export const LIMITS = {
  importsPerDay: 10,
  chatsPerHour: 60,
  globalCallsPerDay: 200,
} as const;

const tooMany = (message: string) =>
  new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);

/**
 * Gate for the paid manual features: both API keys configured, the caller on
 * the AI_ALLOWED_EMAILS allowlist (never the demo user), and DB-backed usage
 * limits (serverless functions keep no memory between requests).
 */
@Injectable()
export class AiAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  configured(): boolean {
    return (
      !!this.config.get<string>('ANTHROPIC_API_KEY') &&
      !!this.config.get<string>('VOYAGE_API_KEY')
    );
  }

  allowed(user: AuthUserDto): boolean {
    if (user.isDemo || !this.configured()) return false;
    const list = (this.config.get<string>('AI_ALLOWED_EMAILS') ?? '')
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    return list.includes(user.email.trim().toLowerCase());
  }

  async assertCanUse(user: AuthUserDto, kind: AiKind): Promise<void> {
    if (!this.configured()) {
      throw new ServiceUnavailableException('Manual import not configured');
    }
    if (!this.allowed(user)) {
      throw new ForbiddenException('Manual features are invite-only');
    }
    const now = this.clock().getTime();
    const dayAgo = new Date(now - DAY_MS);
    const [mine, global] = await Promise.all([
      this.prisma.aiUsage.count({
        where: {
          userId: user.id,
          kind,
          createdAt: {
            gte: kind === 'IMPORT' ? dayAgo : new Date(now - HOUR_MS),
          },
        },
      }),
      this.prisma.aiUsage.count({ where: { createdAt: { gte: dayAgo } } }),
    ]);
    if (kind === 'IMPORT' && mine >= LIMITS.importsPerDay) {
      throw tooMany('Daily import limit reached');
    }
    if (kind === 'CHAT' && mine >= LIMITS.chatsPerHour) {
      throw tooMany('Chat limit reached, try again later');
    }
    if (global >= LIMITS.globalCallsPerDay) {
      throw tooMany('Daily AI budget reached');
    }
  }

  async record(userId: string, kind: AiKind, usage: LlmUsage): Promise<void> {
    await this.prisma.aiUsage.create({
      data: {
        userId,
        kind,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        createdAt: this.clock(),
      },
    });
  }
}
