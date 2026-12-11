import type { Embedder } from './ports.js';

/**
 * Default model: `voyage-4` (Voyage docs, Aug 2026: general-purpose and
 * multilingual retrieval, 1024 dimensions, 32k context, 320k tokens/request).
 * German and English manuals are both common for Austrian users.
 */
export const DEFAULT_VOYAGE_MODEL = 'voyage-4';

/** The slice of the `voyageai` client this embedder uses (stubbed in tests). */
export interface VoyageLikeClient {
  embed(req: {
    input: string[];
    model: string;
    inputType?: 'document' | 'query';
  }): Promise<{ data?: { embedding?: number[] }[] | null }>;
}

export class VoyageEmbedder implements Embedder {
  constructor(
    private readonly client: VoyageLikeClient,
    readonly model: string,
    private readonly batchSize = 64,
  ) {}

  async embed(
    texts: string[],
    kind: 'document' | 'query',
  ): Promise<number[][]> {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const input = texts.slice(i, i + this.batchSize);
      const res = await this.client.embed({
        input,
        model: this.model,
        inputType: kind,
      });
      const vectors = (res.data ?? []).map((d) => d.embedding);
      if (vectors.length !== input.length || vectors.some((v) => !v)) {
        throw new Error('Voyage returned an incomplete embedding batch');
      }
      out.push(...(vectors as number[][]));
    }
    return out;
  }
}
