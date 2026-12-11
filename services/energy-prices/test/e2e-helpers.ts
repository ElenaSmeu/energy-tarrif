import { readFileSync } from 'node:fs';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { AuthResponseDto, AuthUserDto } from '@energy/shared-types';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { CLOCK } from '../src/common/clock.js';
import { SmartEnergyClient } from '../src/ingestion/smart-energy.client.js';
import { parseSmartEnergyResponse } from '../src/ingestion/smart-energy.parser.js';

process.env.INGEST_ON_START = 'false';
process.env.JWT_SECRET ??= 'e2e-test-secret';

export const fixtureRaw: unknown = JSON.parse(
  readFileSync(
    new URL('./fixtures/price-2026-12-02.json', import.meta.url),
    'utf8',
  ),
);
export const fixtureParsed = () => parseSmartEnergyResponse(fixtureRaw);

export interface TestApp {
  app: INestApplication;
  fetchPrices: ReturnType<typeof vi.fn>;
  setNow: (d: Date) => void;
}

/** A provider to replace in the test module (e.g. EMBEDDER → FakeEmbedder). */
export interface ProviderOverride {
  provide: unknown;
  useValue: unknown;
}

export async function createTestApp(
  now: Date,
  overrides: ProviderOverride[] = [],
): Promise<TestApp> {
  let current = now;
  const fetchPrices = vi.fn();
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(SmartEnergyClient)
    .useValue({ fetchPrices })
    .overrideProvider(CLOCK)
    .useValue(() => current);
  for (const o of overrides) {
    builder = builder.overrideProvider(o.provide).useValue(o.useValue);
  }
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return { app, fetchPrices, setNow: (d) => (current = d) };
}

let counter = 0;

/** Registers a fresh user (unique email unless given) and returns token + user. */
export async function registerAndLogin(
  app: INestApplication,
  email = `user${Date.now()}-${counter++}@example.com`,
  password = 'password123',
): Promise<{ token: string; user: AuthUserDto }> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, password })
    .expect(201);
  const body = res.body as AuthResponseDto;
  return { token: body.accessToken, user: body.user };
}

/** `Authorization` header value helper. */
export const bearer = (token: string) => `Bearer ${token}`;

/** Creates (idempotently) the demo user, as the seed does. */
export async function seedDemoUser(prisma: PrismaService) {
  return prisma.user.upsert({
    where: { email: 'demo@energy.local' },
    update: { isDemo: true },
    create: {
      email: 'demo@energy.local',
      passwordHash: await bcrypt.hash('demo-password', 10),
      isDemo: true,
    },
  });
}
