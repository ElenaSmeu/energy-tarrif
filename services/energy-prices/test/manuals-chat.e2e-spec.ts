import request from 'supertest';
import {
  type ChatEvent,
  EMBEDDER,
  FILE_STORE,
  LLM_CLIENT,
} from '../src/manuals/ports.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  bearer,
  createTestApp,
  registerAndLogin,
  type TestApp,
} from './e2e-helpers.js';
import { FakeEmbedder, FakeLlm, MemoryFileStore } from './fakes.js';

const FRIEND = 'friend-chat@example.com';
const ENV_KEYS = ['ANTHROPIC_API_KEY', 'VOYAGE_API_KEY', 'AI_ALLOWED_EMAILS'];

function parseSse(body: string): ChatEvent[] {
  return body
    .split('\n\n')
    .filter((b) => b.startsWith('data: '))
    .map((b) => JSON.parse(b.slice('data: '.length)) as ChatEvent);
}

describe('ask your manual (e2e)', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let llm: FakeLlm;
  const embedder = new FakeEmbedder();
  let friend: { token: string; user: { id: string } };
  let stranger: { token: string; user: { id: string } };
  let applianceId: string;
  let ecoId: string;
  let ownChunkIds: Set<string>;
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  const http = () => request(t.app.getHttpServer());

  const chat = (token: string, messages: unknown, id = applianceId) =>
    http()
      .post(`/api/appliances/${id}/chat`)
      .set('Authorization', bearer(token))
      .send({ messages });
  const ask = [{ role: 'user', content: 'What does Eco cost?' }];

  async function seedManual(
    userId: string,
    texts: { page: number; text: string }[],
  ) {
    const appliance = await prisma.appliance.create({
      data: {
        userId,
        name: 'DW-450',
        durationMin: 225,
        powerKw: 0.227,
        earliestStart: '22:00',
        latestEnd: '07:00',
      },
    });
    const doc = await prisma.manualDocument.create({
      data: {
        applianceId: appliance.id,
        userId,
        filename: 'm.pdf',
        fileKey: 'local:00000000-0000-0000-0000-000000000000.pdf',
        pageCount: 4,
        status: 'READY',
        embeddingModel: embedder.model,
      },
    });
    const vectors = await embedder.embed(
      texts.map((x) => x.text),
      'document',
    );
    const chunks = await Promise.all(
      texts.map((x, i) =>
        prisma.manualChunk.create({
          data: {
            documentId: doc.id,
            page: x.page,
            index: i,
            text: x.text,
            embedding: vectors[i],
          },
        }),
      ),
    );
    return { appliance, chunks };
  }

  beforeAll(async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-test';
    process.env.VOYAGE_API_KEY = 'pa-test';
    process.env.AI_ALLOWED_EMAILS = `${FRIEND},stranger-chat@example.com`;
    llm = new FakeLlm();
    t = await createTestApp(new Date('2026-12-02T09:00:00Z'), [
      { provide: EMBEDDER, useValue: embedder },
      { provide: LLM_CLIENT, useValue: llm },
      { provide: FILE_STORE, useValue: new MemoryFileStore() },
    ]);
    prisma = t.app.get(PrismaService);
    friend = await registerAndLogin(t.app, FRIEND);
    stranger = await registerAndLogin(t.app, 'stranger-chat@example.com');
  });
  afterAll(async () => {
    await t.app.close();
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });
  beforeEach(async () => {
    await prisma.appliance.deleteMany();
    await prisma.aiUsage.deleteMany();
    const mine = await seedManual(friend.user.id, [
      { page: 2, text: 'Safety instructions for the dishwasher.' },
      { page: 3, text: 'Programm Energie Eco 50° 0,85 kWh 3:40' },
    ]);
    applianceId = mine.appliance.id;
    ownChunkIds = new Set(mine.chunks.map((c) => c.id));
    ecoId = (
      await prisma.applianceProgram.create({
        data: {
          applianceId,
          name: 'Eco 50°',
          energyKwh: 0.85,
          durationMin: 220,
          sourcePages: [3],
          origin: 'EXTRACTED',
        },
      })
    ).id;
    // Another user's manual that matches the query even better.
    await seedManual(stranger.user.id, [
      { page: 1, text: 'Eco Energie Eco Energie Eco Energie' },
    ]);
    llm.chatCalls = [];
    llm.searchResults = [];
    llm.costResults = [];
    llm.chatScript = [
      { searchManual: 'Eco Energie' },
      { estimateCost: () => ({ programId: ecoId }) },
      { text: 'Eco uses 0.85 kWh [p. 3] and costs … [p. 99]' },
    ];
  });

  it('streams text, verified citations and done; records usage', async () => {
    const res = await chat(friend.token, ask).expect(200);
    expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
    const events = parseSse(res.text);
    const text = events
      .flatMap((e) => (e.type === 'text' ? [e.text] : []))
      .join('');
    expect(text).toBe('Eco uses 0.85 kWh [p. 3] and costs …');
    const pages = events.flatMap((e) =>
      e.type === 'citation' ? [e.citation.page] : [],
    );
    expect(pages).toEqual([3]);
    expect(events.at(-1)?.type).toBe('done');
    expect(
      await prisma.aiUsage.count({
        where: { kind: 'CHAT', userId: friend.user.id },
      }),
    ).toBe(1);
    expect(llm.costResults[0]).toMatchObject({
      billedMin: 225,
      powerKw: 0.227,
    });
    expect(llm.chatCalls[0].programs).toEqual([
      { id: ecoId, name: 'Eco 50°', complete: true },
    ]);
  });

  it("searches only the caller's appliance", async () => {
    await chat(friend.token, ask).expect(200);
    const hits = llm.searchResults[0];
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => ownChunkIds.has(h.chunkId))).toBe(true);
  });

  it("cannot price another appliance's program", async () => {
    const theirs = await prisma.appliance.findFirstOrThrow({
      where: { userId: stranger.user.id },
    });
    const theirProgram = await prisma.applianceProgram.create({
      data: {
        applianceId: theirs.id,
        name: 'X',
        energyKwh: 1,
        durationMin: 60,
        sourcePages: [1],
        origin: 'EXTRACTED',
      },
    });
    llm.chatScript = [
      { estimateCost: { programId: theirProgram.id } },
      { text: 'ok' },
    ];
    await expect(chat(friend.token, ask)).resolves.toBeDefined();
    expect(llm.costResults).toHaveLength(0); // the tool threw (404) instead of returning a price
  });

  it('403 JSON for users not on the allowlist', async () => {
    const other = await registerAndLogin(t.app);
    const own = await seedManual(other.user.id, [{ page: 1, text: 'Eco' }]);
    const res = await chat(other.token, ask, own.appliance.id).expect(403);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(llm.chatCalls).toHaveLength(0);
  });

  it("404 for another user's appliance", async () => {
    await chat(stranger.token, ask).expect(404);
  });

  it('429 after 60 messages in an hour', async () => {
    await prisma.aiUsage.createMany({
      data: Array.from({ length: 60 }, () => ({
        userId: friend.user.id,
        kind: 'CHAT' as const,
      })),
    });
    const res = await chat(friend.token, ask).expect(429);
    expect(res.body.message).toBe('Chat limit reached, try again later');
  });

  it('validates the history', async () => {
    const many = Array.from({ length: 21 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: 'hi',
    }));
    await chat(friend.token, many).expect(400);
    await chat(friend.token, []).expect(400);
    await chat(friend.token, [{ role: 'assistant', content: 'hi' }]).expect(
      400,
    );
    await chat(friend.token, [
      { role: 'user', content: 'x'.repeat(4001) },
    ]).expect(400);
    await chat(friend.token, [{ role: 'system', content: 'hi' }]).expect(400);
  });

  it('409 before a manual is imported', async () => {
    await prisma.manualDocument.updateMany({
      where: { applianceId },
      data: { status: 'FAILED' },
    });
    const res = await chat(friend.token, ask).expect(409);
    expect(res.body.message).toBe('Import a manual first');
  });

  it('streams an error event when the model fails mid-answer', async () => {
    llm.chatScript = [{ text: 'Partial' }, { error: 'AI service error' }];
    const events = parseSse((await chat(friend.token, ask).expect(200)).text);
    expect(events.at(-1)).toEqual({
      type: 'error',
      message: 'AI service error',
    });
    expect(await prisma.aiUsage.count({ where: { kind: 'CHAT' } })).toBe(1);
  });
});
