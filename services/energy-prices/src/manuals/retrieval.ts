import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { EMBEDDER, type Embedder, type ManualHit } from './ports.js';

export function cosine(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}

/** Brute-force cosine top-k; chunks without an embedding are skipped. */
export function topByCosine(
  query: number[],
  chunks: { id: string; embedding: number[] }[],
  k: number,
): { id: string; score: number }[] {
  return chunks
    .filter((c) => c.embedding.length > 0)
    .map((c) => ({ id: c.id, score: cosine(query, c.embedding) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** Reciprocal-rank fusion (1 / (60 + rank)) of vector and full-text hits; ties by first appearance. */
export function rankHybrid(
  vectorHits: { id: string; score: number }[],
  textHits: { id: string; rank: number }[],
  k: number,
): string[] {
  const fused = new Map<string, { score: number; order: number }>();
  const add = (id: string, rank: number) => {
    const cur = fused.get(id) ?? { score: 0, order: fused.size };
    cur.score += 1 / (60 + rank);
    fused.set(id, cur);
  };
  vectorHits.forEach((h, i) => add(h.id, i + 1));
  textHits.forEach((h) => add(h.id, h.rank));
  return [...fused.entries()]
    .sort((a, b) => b[1].score - a[1].score || a[1].order - b[1].order)
    .slice(0, k)
    .map(([id]) => id);
}

/** OR-query of the words in `q` for to_tsquery (no operators from user text). */
export function toOrTsQuery(q: string): string {
  const words = q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words)].slice(0, 32).join(' | ');
}

export interface RetrievalHit extends ManualHit {
  score: number;
}

@Injectable()
export class RetrievalService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
  ) {}

  /**
   * Hybrid search over one appliance's READY manuals, or only over
   * `documentId` (the manual being imported). The vector part uses only chunks
   * embedded with the current model; the full-text part covers all chunks.
   */
  async search(
    applianceId: string,
    query: string,
    k = 8,
    documentId?: string,
  ): Promise<RetrievalHit[]> {
    const docs = await this.prisma.manualDocument.findMany({
      where: documentId
        ? { applianceId, id: documentId }
        : { applianceId, status: 'READY' },
      select: { id: true, embeddingModel: true },
    });
    if (docs.length === 0) return [];
    const docIds = docs.map((d) => d.id);
    const chunks = await this.prisma.manualChunk.findMany({
      where: { documentId: { in: docIds } },
      select: {
        id: true,
        documentId: true,
        page: true,
        text: true,
        embedding: true,
      },
    });
    const byId = new Map(chunks.map((c) => [c.id, c]));

    const sameModel = new Set(
      docs
        .filter((d) => d.embeddingModel === this.embedder.model)
        .map((d) => d.id),
    );
    const embeddable = chunks.filter((c) => sameModel.has(c.documentId));
    const vectorHits = embeddable.some((c) => c.embedding.length > 0)
      ? topByCosine(
          (await this.embedder.embed([query], 'query'))[0],
          embeddable,
          k,
        )
      : [];

    const tsq = toOrTsQuery(query);
    const textRows = tsq
      ? await this.prisma.$queryRaw<{ id: string }[]>`
          SELECT id FROM "ManualChunk"
          WHERE "documentId" = ANY(${docIds})
            AND to_tsvector('simple', text) @@ to_tsquery('simple', ${tsq})
          ORDER BY ts_rank(to_tsvector('simple', text), to_tsquery('simple', ${tsq})) DESC, index
          LIMIT ${k}`
      : [];
    const textHits = textRows.map((r, i) => ({ id: r.id, rank: i + 1 }));

    const scores = new Map(vectorHits.map((h) => [h.id, h.score]));
    return rankHybrid(vectorHits, textHits, k).map((id) => {
      const c = byId.get(id)!;
      return {
        chunkId: c.id,
        documentId: c.documentId,
        page: c.page,
        text: c.text,
        score: scores.get(id) ?? 0,
      };
    });
  }
}
