import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { CLOCK } from '../src/common/clock.js';
import { SmartEnergyClient } from '../src/ingestion/smart-energy.client.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { IngestionService } from '../src/ingestion/ingestion.service.js';
import { ALERT_EVALUATION } from '../src/ingestion/alert-evaluation.token.js';
import { SmartEnergyFormatError } from '../src/ingestion/smart-energy.parser.js';
import {
  bearer,
  createTestApp,
  fixtureParsed,
  registerAndLogin,
  type TestApp,
} from './e2e-helpers.js';

describe('ingestion (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let prisma: PrismaService;
  let ingestion: IngestionService;
  let token: string;

  beforeAll(async () => {
    t = await createTestApp(new Date('2026-12-01T12:00:00Z'));
    app = t.app;
    prisma = app.get(PrismaService);
    ingestion = app.get(IngestionService);
    token = (await registerAndLogin(app)).token;
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await prisma.pricePoint.deleteMany();
    await prisma.ingestionRun.deleteMany();
    t.fetchPrices.mockReset();
    t.setNow(new Date('2026-12-01T12:00:00Z'));
  });

  it('run stores 96 rows and records SUCCESS run', async () => {
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    const result = await ingestion.run();
    expect(result.status).toBe('SUCCESS');
    expect(result.rowsUpserted).toBe(96);
    expect(result.newSlots).toHaveLength(96);
    expect(await prisma.pricePoint.count()).toBe(96);
    const runs = await prisma.ingestionRun.findMany();
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('SUCCESS');
    expect(runs[0].rowsUpserted).toBe(96);
    expect(runs[0].finishedAt).not.toBeNull();
  });

  it('second run with same data keeps 96 rows, rowsUpserted 96, newSlots empty', async () => {
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    await ingestion.run();
    const second = await ingestion.run();
    expect(second.rowsUpserted).toBe(96);
    expect(second.newSlots).toEqual([]);
    expect(await prisma.pricePoint.count()).toBe(96);
  });

  it('newSlots excludes slots in the past', async () => {
    t.setNow(new Date('2026-12-02T09:00:00+01:00'));
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    const result = await ingestion.run();
    // slots 09:00 .. 23:45 => 60 slots
    expect(result.rowsUpserted).toBe(96);
    expect(result.newSlots).toHaveLength(60);
    expect(result.newSlots[0].startsAt.toISOString()).toBe(
      '2026-12-02T08:00:00.000Z',
    );
  });

  it('changed value for an existing slot is updated', async () => {
    const parsed = fixtureParsed();
    t.fetchPrices.mockResolvedValue(parsed);
    await ingestion.run();
    const changed = {
      ...parsed,
      points: parsed.points.map((p, i) =>
        i === 0 ? { ...p, valueCtKwh: 99.5 } : p,
      ),
    };
    t.fetchPrices.mockResolvedValue(changed);
    const result = await ingestion.run();
    expect(result.newSlots).toEqual([]);
    const row = await prisma.pricePoint.findFirstOrThrow({
      where: { startsAt: parsed.points[0].startsAt },
    });
    expect(Number(row.valueCtKwh)).toBe(99.5);
    expect(await prisma.pricePoint.count()).toBe(96);
  });

  it('client throws -> run FAILED with error text, previous rows unchanged, run() resolves', async () => {
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    await ingestion.run();
    t.fetchPrices.mockRejectedValue(new SmartEnergyFormatError('boom down'));
    const result = await ingestion.run();
    expect(result.status).toBe('FAILED');
    expect(result.rowsUpserted).toBe(0);
    expect(result.newSlots).toEqual([]);
    expect(await prisma.pricePoint.count()).toBe(96);
    const failed = await prisma.ingestionRun.findFirstOrThrow({
      where: { status: 'FAILED' },
    });
    expect(failed.error).toContain('boom down');
    expect(failed.finishedAt).not.toBeNull();
  });

  it('a started run is visible as RUNNING until it finishes', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    t.fetchPrices.mockImplementation(async () => {
      await gate;
      return fixtureParsed();
    });
    const pending = ingestion.run();
    await vi.waitFor(async () => {
      expect(await prisma.ingestionRun.count()).toBe(1);
    });
    const mid = await request(app.getHttpServer())
      .get('/api/ingestion/runs')
      .set('Authorization', bearer(token));
    expect(mid.body[0]).toMatchObject({
      status: 'RUNNING',
      finishedAt: null,
      error: null,
    });
    release();
    expect((await pending).status).toBe('SUCCESS');
    const done = await request(app.getHttpServer())
      .get('/api/ingestion/runs')
      .set('Authorization', bearer(token));
    expect(done.body[0].status).toBe('SUCCESS');
    expect(done.body[0].finishedAt).not.toBeNull();
  });

  it('run() resolves FAILED when recording the run throws', async () => {
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    const spy = vi
      .spyOn(prisma.ingestionRun, 'create')
      .mockRejectedValueOnce(new Error('db down'));
    await expect(ingestion.run()).resolves.toEqual({
      status: 'FAILED',
      rowsUpserted: 0,
      newSlots: [],
    });
    spy.mockRestore();
    expect(await prisma.pricePoint.count()).toBe(0);
  });

  it('run() resolves FAILED when finalizing the run record throws', async () => {
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    const spy = vi
      .spyOn(prisma.ingestionRun, 'update')
      .mockRejectedValueOnce(new Error('db down'));
    const result = await ingestion.run();
    spy.mockRestore();
    expect(result.status).toBe('FAILED');
    expect(result.newSlots).toEqual([]);
  });

  it('POST /api/ingestion/run and GET /api/ingestion/runs', async () => {
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    const post = await request(app.getHttpServer())
      .post('/api/ingestion/run')
      .set('Authorization', bearer(token));
    expect(post.status).toBe(201);
    expect(post.body).toMatchObject({ status: 'SUCCESS', rowsUpserted: 96 });
    const runs = await request(app.getHttpServer())
      .get('/api/ingestion/runs')
      .set('Authorization', bearer(token));
    expect(runs.status).toBe(200);
    expect(runs.body).toHaveLength(1);
    expect(runs.body[0]).toMatchObject({
      status: 'SUCCESS',
      rowsUpserted: 96,
      error: null,
    });
    expect(typeof runs.body[0].startedAt).toBe('string');
  });
});

describe('ingestion alert hook (e2e)', () => {
  const evaluate = vi.fn();

  let app: INestApplication;
  let prisma: PrismaService;
  let ingestion: IngestionService;
  let fetchPrices: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    fetchPrices = vi.fn();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SmartEnergyClient)
      .useValue({ fetchPrices })
      .overrideProvider(CLOCK)
      .useValue(() => new Date('2026-12-01T12:00:00Z'))
      .overrideProvider(ALERT_EVALUATION)
      .useValue({ evaluate })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
    ingestion = app.get(IngestionService);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await prisma.pricePoint.deleteMany();
    await prisma.ingestionRun.deleteMany();
    evaluate.mockReset();
    fetchPrices.mockResolvedValue(fixtureParsed());
  });

  it('calls the hook with new slots only when non-empty', async () => {
    evaluate.mockResolvedValue(undefined);
    await ingestion.run();
    expect(evaluate).toHaveBeenCalledTimes(1);
    expect(evaluate.mock.calls[0][0]).toHaveLength(96);
    await ingestion.run();
    expect(evaluate).toHaveBeenCalledTimes(1);
  });

  it('hook failure does not mark the run FAILED', async () => {
    evaluate.mockRejectedValue(new Error('hook broke'));
    const result = await ingestion.run();
    expect(result.status).toBe('SUCCESS');
    const run = await prisma.ingestionRun.findFirstOrThrow();
    expect(run.status).toBe('SUCCESS');
    expect(run.error).toBeNull();
  });
});
