import { createHash, randomUUID } from 'node:crypto';
import {
  type ChatEvent,
  type ChatTurnInput,
  type Embedder,
  type EstimateCostArgs,
  type ExtractionChunk,
  FileNotFoundError,
  type FileStore,
  type LlmClient,
  type LlmUsage,
  type ManualHit,
  type RawExtraction,
} from '../src/manuals/ports.js';

const DIM = 64;

/** Deterministic bag-of-words embedding: similar words → similar vectors. */
export class FakeEmbedder implements Embedder {
  readonly model = 'fake-bow-64';
  calls: { texts: string[]; kind: 'document' | 'query' }[] = [];

  embed(texts: string[], kind: 'document' | 'query'): Promise<number[][]> {
    this.calls.push({ texts, kind });
    return Promise.resolve(texts.map(bagOfWords));
  }
}

function bagOfWords(text: string): number[] {
  const v = Array.from({ length: DIM }, () => 0);
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const h = createHash('sha1').update(word).digest();
    v[h[0] % DIM] += 1;
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}

/** One step of a scripted chat turn. */
export type ChatStep =
  | { searchManual: string }
  | { estimateCost: EstimateCostArgs | (() => EstimateCostArgs) }
  | { text: string }
  | { error: string };

export class FakeLlm implements LlmClient {
  extractCalls: ExtractionChunk[][] = [];
  chatCalls: ChatTurnInput[] = [];
  searchResults: ManualHit[][] = [];
  costResults: unknown[] = [];
  usage: LlmUsage = { inputTokens: 100, outputTokens: 50 };

  constructor(
    public extractImpl: (chunks: ExtractionChunk[]) => RawExtraction = () => ({
      applianceType: null,
      programs: [],
      standbyW: null,
      ratedPowerKw: null,
      notes: [],
    }),
    public chatScript: ChatStep[] = [],
  ) {}

  extract(
    chunks: ExtractionChunk[],
  ): Promise<{ result: RawExtraction; usage: LlmUsage }> {
    this.extractCalls.push(chunks);
    try {
      return Promise.resolve({
        result: this.extractImpl(chunks),
        usage: this.usage,
      });
    } catch (err) {
      return Promise.reject(err as Error);
    }
  }

  async *chat(input: ChatTurnInput): AsyncIterable<ChatEvent> {
    this.chatCalls.push(input);
    for (const step of this.chatScript) {
      if ('searchManual' in step) {
        this.searchResults.push(
          await input.tools.searchManual(step.searchManual),
        );
      } else if ('estimateCost' in step) {
        const args =
          typeof step.estimateCost === 'function'
            ? step.estimateCost()
            : step.estimateCost;
        this.costResults.push(await input.tools.estimateCost(args));
      } else if ('text' in step) {
        yield { type: 'text', text: step.text };
      } else {
        yield { type: 'error', message: step.error };
        return;
      }
    }
    yield { type: 'done', usage: this.usage };
  }
}

/** In-memory local-mode store. */
export class MemoryFileStore implements FileStore {
  readonly mode = 'local' as const;
  files = new Map<string, Uint8Array>();

  read(fileKey: string): Promise<Uint8Array> {
    const bytes = this.files.get(fileKey);
    return bytes
      ? Promise.resolve(bytes)
      : Promise.reject(new FileNotFoundError(fileKey));
  }
  save(bytes: Uint8Array): Promise<string> {
    const key = `local:${randomUUID()}.pdf`;
    this.files.set(key, bytes);
    return Promise.resolve(key);
  }
  delete(fileKey: string): Promise<void> {
    this.files.delete(fileKey);
    return Promise.resolve();
  }
  publicUrl(fileKey: string): Promise<string> {
    return Promise.resolve(`/files/${encodeURIComponent(fileKey)}`);
  }
  owns(fileKey: string): boolean {
    return fileKey.startsWith('local:');
  }
}
