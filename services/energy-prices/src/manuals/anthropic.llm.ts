import Anthropic from '@anthropic-ai/sdk';
import {
  BadGatewayException,
  HttpException,
  HttpStatus,
  UnprocessableEntityException,
} from '@nestjs/common';
import { CHAT_SYSTEM, EXTRACTION_SYSTEM } from './prompts.js';
import {
  AiRefusalError,
  AiUnavailableError,
  type ChatEvent,
  type ChatTurnInput,
  type EstimateCostArgs,
  type ExtractionChunk,
  type LlmClient,
  type LlmUsage,
  type RawExtraction,
} from './ports.js';

export const MODEL = 'claude-opus-5-5';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const MAX_TOOL_ROUNDS = 6;

const num = { type: ['number', 'null'] } as const;
const ids = { type: 'array', items: { type: 'string' } } as const;
const sourcedValue = {
  type: ['object', 'null'],
  properties: { value: { type: 'number' }, sourceChunkIds: ids },
  required: ['value', 'sourceChunkIds'],
  additionalProperties: false,
} as const;

/** JSON schema of RawExtraction for structured outputs. */
export const EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    applianceType: { type: ['string', 'null'] },
    programs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          energyKwh: num,
          durationMin: num,
          sourceChunkIds: ids,
          quote: { type: 'string' },
        },
        required: [
          'name',
          'energyKwh',
          'durationMin',
          'sourceChunkIds',
          'quote',
        ],
        additionalProperties: false,
      },
    },
    standbyW: sourcedValue,
    ratedPowerKw: sourcedValue,
    notes: { type: 'array', items: { type: 'string' } },
  },
  required: ['applianceType', 'programs', 'standbyW', 'ratedPowerKw', 'notes'],
  additionalProperties: false,
};

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'search_manual',
    description:
      "Search this appliance's manual. Returns the most relevant excerpts with their page numbers.",
    strict: true,
    eager_input_streaming: true,
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: "What to look for, in the manual's language or English.",
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'estimate_cost',
    description:
      "Running cost in euro cents from stored electricity prices. Give programId (from the manual's program list) or energyKwh + durationMin. " +
      "With startAt (ISO time) it prices a run starting then; without it, it finds the cheapest start in the appliance's allowed window on date (YYYY-MM-DD, default today).",
    strict: true,
    eager_input_streaming: true,
    input_schema: {
      type: 'object',
      properties: {
        programId: { type: ['string', 'null'] },
        energyKwh: { type: ['number', 'null'] },
        durationMin: { type: ['number', 'null'] },
        startAt: {
          type: ['string', 'null'],
          description: 'ISO 8601 start time',
        },
        date: { type: ['string', 'null'], description: 'YYYY-MM-DD (Vienna)' },
      },
      required: ['programId', 'energyKwh', 'durationMin', 'startAt', 'date'],
      additionalProperties: false,
    },
  },
];

class ToolInputError extends Error {}

const str = (v: unknown, max: number): string | undefined => {
  if (v === null || v === undefined) return undefined;
  if (typeof v !== 'string' || v.length > max)
    throw new ToolInputError('invalid string');
  return v;
};
const pos = (v: unknown): number | undefined => {
  if (v === null || v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
    throw new ToolInputError('invalid number');
  }
  return v;
};

/** Validates tool input before running it (eager input streaming skips server validation). */
export function parseToolInput(
  name: string,
  input: unknown,
):
  { tool: 'search'; query: string } | { tool: 'cost'; args: EstimateCostArgs } {
  if (typeof input !== 'object' || input === null)
    throw new ToolInputError('not an object');
  const o = input as Record<string, unknown>;
  if (name === 'search_manual') {
    const query = str(o.query, 500)?.trim();
    if (!query) throw new ToolInputError('query required');
    return { tool: 'search', query };
  }
  if (name === 'estimate_cost') {
    return {
      tool: 'cost',
      args: {
        programId: str(o.programId, 64),
        energyKwh: pos(o.energyKwh),
        durationMin: pos(o.durationMin),
        startAt: str(o.startAt, 40),
        date: str(o.date, 10),
      },
    };
  }
  throw new ToolInputError(`unknown tool ${name}`);
}

const addUsage = (sum: LlmUsage, u: Anthropic.Beta.BetaUsage): void => {
  sum.inputTokens +=
    u.input_tokens +
    (u.cache_creation_input_tokens ?? 0) +
    (u.cache_read_input_tokens ?? 0);
  sum.outputTokens += u.output_tokens;
};

/** Maps SDK errors to HTTP errors for callers (429 / 502), refusals to 422. */
export function toHttpError(err: unknown): unknown {
  if (err instanceof HttpException) return err;
  if (err instanceof AiRefusalError) {
    return new UnprocessableEntityException("Couldn't process this document");
  }
  if (err instanceof Anthropic.RateLimitError) {
    return new HttpException(
      'AI service is busy, try again later',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  if (err instanceof Anthropic.APIError || err instanceof AiUnavailableError) {
    return new BadGatewayException('AI service error');
  }
  return err;
}

/** Per-appliance context (after the cached system prompt). */
export function chatContext(
  input: Pick<ChatTurnInput, 'applianceName' | 'programs'>,
): string {
  const programs = input.programs.length
    ? input.programs
        .map(
          (p) =>
            `- ${JSON.stringify(p.name)} (programId ${p.id}${p.complete ? '' : ', energy or duration unknown'})`,
        )
        .join('\n')
    : '- none extracted yet';
  return `The appliance is ${JSON.stringify(input.applianceName)}. Its programs:\n${programs}`;
}

export class AnthropicLlmClient implements LlmClient {
  constructor(private readonly client: Anthropic) {}

  async extract(
    chunks: ExtractionChunk[],
  ): Promise<{ result: RawExtraction; usage: LlmUsage }> {
    const excerpts = chunks
      .map((c) => `[chunk ${c.id}, page ${c.page}]\n${c.text}`)
      .join('\n\n');
    const message = await this.client.beta.messages
      .stream({
        model: MODEL,
        max_tokens: 16000,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        output_config: {
          effort: 'medium',
          format: { type: 'json_schema', schema: EXTRACTION_SCHEMA },
        },
        system: EXTRACTION_SYSTEM,
        messages: [
          {
            role: 'user',
            content: `Manual excerpts:\n\n${excerpts}\n\nExtract the energy facts.`,
          },
        ],
      })
      .finalMessage();
    if (message.stop_reason === 'refusal') throw new AiRefusalError('refused');
    if (message.stop_reason === 'max_tokens') {
      throw new AiUnavailableError('extraction output truncated');
    }
    const text = message.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    const usage = { inputTokens: 0, outputTokens: 0 };
    addUsage(usage, message.usage);
    return { result: JSON.parse(text) as RawExtraction, usage };
  }

  async *chat(input: ChatTurnInput): AsyncIterable<ChatEvent> {
    const usage: LlmUsage = { inputTokens: 0, outputTokens: 0 };
    const messages: Anthropic.Beta.BetaMessageParam[] = input.history.map(
      (m) => ({
        role: m.role,
        content: m.content,
      }),
    );
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const stream = this.client.beta.messages.stream({
        model: MODEL,
        max_tokens: 16000,
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
        output_config: { effort: 'low' },
        system: [
          {
            type: 'text',
            text: CHAT_SYSTEM,
            cache_control: { type: 'ephemeral' },
          },
          { type: 'text', text: chatContext(input) },
        ],
        tools: TOOLS,
        // Last round: no more tool calls, the model must answer.
        ...(round === MAX_TOOL_ROUNDS
          ? { tool_choice: { type: 'none' as const } }
          : {}),
        messages,
      });
      for await (const event of stream) {
        if (
          event.type === 'content_block_delta' &&
          event.delta.type === 'text_delta'
        ) {
          yield { type: 'text', text: event.delta.text };
        }
      }
      const message = await stream.finalMessage();
      addUsage(usage, message.usage);
      if (message.stop_reason === 'refusal')
        throw new AiRefusalError('refused');

      const toolUses = message.content.filter(
        (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use',
      );
      if (toolUses.length === 0) break;
      if (message.stop_reason === 'max_tokens') {
        throw new AiUnavailableError('tool input truncated');
      }
      messages.push({ role: 'assistant', content: message.content });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const use of toolUses) {
        try {
          const parsed = parseToolInput(use.name, use.input);
          const out =
            parsed.tool === 'search'
              ? await input.tools.searchManual(parsed.query)
              : await input.tools.estimateCost(parsed.args);
          results.push({
            type: 'tool_result',
            tool_use_id: use.id,
            content: JSON.stringify(out),
          });
        } catch (err) {
          if (
            !(err instanceof ToolInputError) &&
            !(err instanceof HttpException)
          )
            throw err;
          results.push({
            type: 'tool_result',
            tool_use_id: use.id,
            is_error: true,
            content: err.message,
          });
        }
      }
      messages.push({ role: 'user', content: results });
    }
    yield { type: 'done', usage };
  }
}
