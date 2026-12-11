import type { FeaturesDto } from '@energy/shared-types';
import request from 'supertest';
import { AiAccessService } from '../src/manuals/ai-access.service.js';
import { EMBEDDER, FILE_STORE, LLM_CLIENT } from '../src/manuals/ports.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  bearer,
  createTestApp,
  registerAndLogin,
  seedDemoUser,
  type TestApp,
} from './e2e-helpers.js';
import { FakeEmbedder, FakeLlm, MemoryFileStore } from './fakes.js';

const ENV_KEYS = ['ANTHROPIC_API_KEY', 'VOYAGE_API_KEY', 'AI_ALLOWED_EMAILS'];
const FRIEND = 'friend-access@example.com';

describe('manual AI access (e2e)', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let access: AiAccessService;
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  let friend: {
    token: string;
    user: { id: string; email: string; isDemo: boolean };
  };
  let other: {
    token: string;
    user: { id: string; email: string; isDemo: boolean };
  };

  const features = async (token: string) =>
    (
      await request(t.app.getHttpServer())
        .get('/api/features')
        .set('Authorization', bearer(token))
        .expect(200)
    ).body as FeaturesDto;

  const withKeys = () => {
    process.env.ANTHROPIC_API_KEY = 'sk-test';
    process.env.VOYAGE_API_KEY = 'pa-test';
  };

  beforeAll(async () => {
    process.env.AI_ALLOWED_EMAILS =
      ' Friend-Access@Example.com , someone@else.at';
    withKeys();
    t = await createTestApp(new Date('2026-12-02T10:00:00Z'), [
      { provide: EMBEDDER, useValue: new FakeEmbedder() },
      { provide: LLM_CLIENT, useValue: new FakeLlm() },
      { provide: FILE_STORE, useValue: new MemoryFileStore() },
    ]);
    prisma = t.app.get(PrismaService);
    access = t.app.get(AiAccessService);
    friend = await registerAndLogin(t.app, FRIEND);
    other = await registerAndLogin(t.app);
    await seedDemoUser(prisma);
  });
  afterAll(async () => {
    await t.app.close();
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });
  beforeEach(async () => {
    withKeys();
    await prisma.aiUsage.deleteMany();
  });

  it('requires auth', async () => {
    await request(t.app.getHttpServer()).get('/api/features').expect(401);
  });

  it('reports AI allowed for an allowlisted email (trimmed, case-insensitive)', async () => {
    expect(await features(friend.token)).toEqual({
      ai: true,
      aiAllowed: true,
      uploadMode: 'local',
    });
  });

  it('reports AI not allowed for other users', async () => {
    expect((await features(other.token)).aiAllowed).toBe(false);
  });

  it('never allows the demo user', async () => {
    const res = await request(t.app.getHttpServer())
      .post('/api/auth/demo')
      .expect(201);
    expect((await features(res.body.accessToken)).aiAllowed).toBe(false);
  });

  it('reports ai: false without API keys', async () => {
    delete process.env.VOYAGE_API_KEY;
    expect(await features(friend.token)).toMatchObject({
      ai: false,
      aiAllowed: false,
    });
  });

  it('503 when not configured, 403 when not allowlisted', async () => {
    await expect(
      access.assertCanUse(other.user, 'IMPORT'),
    ).rejects.toMatchObject({
      status: 403,
    });
    delete process.env.ANTHROPIC_API_KEY;
    await expect(
      access.assertCanUse(friend.user, 'IMPORT'),
    ).rejects.toMatchObject({
      status: 503,
    });
  });

  it('allows up to 10 imports per day, then 429', async () => {
    const row = { userId: friend.user.id, kind: 'IMPORT' as const };
    await prisma.aiUsage.createMany({
      data: Array.from({ length: 9 }, () => row),
    });
    await expect(
      access.assertCanUse(friend.user, 'IMPORT'),
    ).resolves.toBeUndefined();
    await prisma.aiUsage.create({ data: row });
    await expect(
      access.assertCanUse(friend.user, 'IMPORT'),
    ).rejects.toMatchObject({
      status: 429,
      message: 'Daily import limit reached',
    });
  });

  it('ignores imports older than 24 h', async () => {
    const old = new Date('2026-12-01T09:00:00Z');
    await prisma.aiUsage.createMany({
      data: Array.from({ length: 10 }, () => ({
        userId: friend.user.id,
        kind: 'IMPORT' as const,
        createdAt: old,
      })),
    });
    await expect(
      access.assertCanUse(friend.user, 'IMPORT'),
    ).resolves.toBeUndefined();
  });

  it('limits chat to 60 messages per hour', async () => {
    await prisma.aiUsage.createMany({
      data: Array.from({ length: 60 }, () => ({
        userId: friend.user.id,
        kind: 'CHAT' as const,
        createdAt: new Date('2026-12-02T09:30:00Z'),
      })),
    });
    await expect(
      access.assertCanUse(friend.user, 'CHAT'),
    ).rejects.toMatchObject({
      status: 429,
      message: 'Chat limit reached, try again later',
    });
  });

  it('enforces the global daily budget across users', async () => {
    await prisma.aiUsage.createMany({
      data: Array.from({ length: 200 }, () => ({
        userId: other.user.id,
        kind: 'CHAT' as const,
        createdAt: new Date('2026-12-02T08:00:00Z'),
      })),
    });
    await expect(
      access.assertCanUse(friend.user, 'IMPORT'),
    ).rejects.toMatchObject({
      status: 429,
      message: 'Daily AI budget reached',
    });
  });

  it('records usage', async () => {
    await access.record(friend.user.id, 'CHAT', {
      inputTokens: 12,
      outputTokens: 3,
    });
    expect(await prisma.aiUsage.findMany()).toMatchObject([
      {
        userId: friend.user.id,
        kind: 'CHAT',
        inputTokens: 12,
        outputTokens: 3,
      },
    ]);
  });
});
