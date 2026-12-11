import { VoyageEmbedder, type VoyageLikeClient } from './voyage.embedder.js';

function stubClient() {
  const calls: { input: string[]; model: string; inputType?: string }[] = [];
  const client: VoyageLikeClient = {
    embed: (req) => {
      calls.push(req);
      // Embedding encodes the text's number so order can be checked.
      return Promise.resolve({
        data: req.input.map((t) => ({ embedding: [Number(t)] })),
      });
    },
  };
  return { client, calls };
}

describe('VoyageEmbedder', () => {
  it('batches by 64 and preserves input order', async () => {
    const { client, calls } = stubClient();
    const texts = Array.from({ length: 130 }, (_, i) => String(i));
    const out = await new VoyageEmbedder(client, 'voyage-4').embed(
      texts,
      'document',
    );
    expect(calls.map((c) => c.input.length)).toEqual([64, 64, 2]);
    expect(out.map((v) => v[0])).toEqual(texts.map(Number));
    expect(calls[0]).toMatchObject({
      model: 'voyage-4',
      inputType: 'document',
    });
  });

  it('passes inputType query for questions', async () => {
    const { client, calls } = stubClient();
    await new VoyageEmbedder(client, 'voyage-4').embed(['1'], 'query');
    expect(calls[0].inputType).toBe('query');
  });

  it('fails when the response is short', async () => {
    const client: VoyageLikeClient = {
      embed: () => Promise.resolve({ data: [] }),
    };
    await expect(
      new VoyageEmbedder(client, 'voyage-4').embed(['1'], 'query'),
    ).rejects.toThrow(/embedding/i);
  });
});
