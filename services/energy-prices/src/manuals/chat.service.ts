import {
  BadRequestException,
  ConflictException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { AuthUserDto, ChatMessageDto } from '@energy/shared-types';
import { PrismaService } from '../prisma/prisma.service.js';
import { AiAccessService } from './ai-access.service.js';
import { toHttpError } from './anthropic.llm.js';
import { verifyCitations } from './citations.js';
import { isComplete } from './manual-dto.js';
import {
  type ChatEvent,
  type ChatTools,
  LLM_CLIENT,
  type LlmClient,
  type LlmUsage,
} from './ports.js';
import { ProgramsService } from './programs.service.js';
import { RetrievalService } from './retrieval.js';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AiAccessService,
    private readonly retrieval: RetrievalService,
    private readonly programs: ProgramsService,
    @Inject(LLM_CLIENT) private readonly llm: LlmClient,
  ) {}

  /**
   * Checks run before streaming starts (so 403/404/409/429/503 are plain JSON
   * errors); the returned iterable then yields the chat events.
   */
  async start(
    user: AuthUserDto,
    applianceId: string,
    history: ChatMessageDto[],
  ): Promise<AsyncIterable<ChatEvent>> {
    if (history.at(-1)?.role !== 'user') {
      throw new BadRequestException('The last message must be from the user');
    }
    const appliance = await this.prisma.appliance.findFirst({
      where: { id: applianceId, userId: user.id },
      include: { programs: { orderBy: { createdAt: 'asc' } } },
    });
    if (!appliance) throw new NotFoundException('Appliance not found');
    await this.access.assertCanUse(user, 'CHAT');
    const ready = await this.prisma.manualDocument.count({
      where: { applianceId, status: 'READY' },
    });
    if (ready === 0) throw new ConflictException('Import a manual first');

    // Tools are closures over this user's appliance; the model never passes its id.
    const seen = new Map<number, { documentId: string; text: string }>();
    const tools: ChatTools = {
      searchManual: async (query) => {
        const hits = await this.retrieval.search(applianceId, query, 8);
        for (const h of hits) {
          if (!seen.has(h.page))
            seen.set(h.page, { documentId: h.documentId, text: h.text });
        }
        return hits.map(({ chunkId, documentId, page, text }) => ({
          chunkId,
          documentId,
          page,
          text,
        }));
      },
      estimateCost: (args) =>
        this.programs.estimateCost(user.id, applianceId, args),
    };

    const events = this.llm.chat({
      history,
      tools,
      applianceName: appliance.name,
      programs: appliance.programs.map((p) => ({
        id: p.id,
        name: p.name,
        complete: isComplete(p),
      })),
    });
    return this.finish(
      user.id,
      verifyCitations(events, (page) => seen.get(page)),
    );
  }

  /** Converts thrown errors into an error event and records the message's usage once. */
  private async *finish(
    userId: string,
    events: AsyncIterable<ChatEvent>,
  ): AsyncIterable<ChatEvent> {
    let usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };
    try {
      for await (const event of events) {
        if (event.type === 'done') usage = event.usage;
        yield event;
        if (event.type === 'done' || event.type === 'error') return;
      }
    } catch (err) {
      const mapped = toHttpError(err);
      if (!(mapped instanceof HttpException)) {
        this.logger.error(`Chat failed: ${String(err)}`);
      }
      yield {
        type: 'error',
        message:
          mapped instanceof HttpException && mapped.getStatus() < 500
            ? mapped.message
            : 'AI service error',
      };
    } finally {
      // Every message counts toward the hourly limit, even a failed one.
      await this.access.record(userId, 'CHAT', usage);
    }
  }
}
