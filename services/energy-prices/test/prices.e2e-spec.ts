import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { IngestionService } from '../src/ingestion/ingestion.service.js';
import { createTestApp, fixtureParsed, type TestApp } from './e2e-helpers.js';

describe('prices (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    t = await createTestApp(new Date('2026-12-02T09:00:00+01:00'));
    app = t.app;
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await prisma.pricePoint.deleteMany();
    await prisma.ingestionRun.deleteMany();
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    await app.get(IngestionService).run();
  });

  it('GET /api/prices/today returns 96 items sorted ascending with numeric values', async () => {
    const res = await request(app.getHttpServer()).get('/api/prices/today');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(96);
    expect(typeof res.body[0].valueCtKwh).toBe('number');
    expect(res.body[0]).toEqual({
      startsAt: '2026-12-01T23:00:00.000Z',
      valueCtKwh: 27.374,
    });
    const times = res.body.map((p: { startsAt: string }) => p.startsAt);
    expect(
      [...times].sort((a: string, b: string) => a.localeCompare(b)),
    ).toEqual(times);
  });

  it('GET /api/prices/stats returns min, max and avg rounded to 3 decimals', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/prices/stats?from=2026-12-01T00:00:00Z&to=2026-12-04T00:00:00Z',
    );
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    const [row] = res.body;
    expect(row.day).toBe('2026-12-02');
    expect(row.min).toBe(27.012);
    expect(row.max).toBe(43.9);
    const values = fixtureParsed().points.map((p) => p.valueCtKwh);
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    expect(row.avg).toBe(Math.round(avg * 1000) / 1000);
  });

  it('GET /api/prices?from&to returns the range', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/prices?from=2026-12-01T23:00:00Z&to=2026-12-02T00:00:00Z',
    );
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(4);
  });

  it('GET /api/prices spanning 40 days -> 400', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/prices?from=2026-11-01T00:00:00Z&to=2026-12-11T00:00:00Z',
    );
    expect(res.status).toBe(400);
  });

  it('GET /api/prices with invalid date or from>to -> 400', async () => {
    const bad = await request(app.getHttpServer()).get(
      '/api/prices?from=x&to=y',
    );
    expect(bad.status).toBe(400);
    const rev = await request(app.getHttpServer()).get(
      '/api/prices?from=2026-12-03T00:00:00Z&to=2026-12-02T00:00:00Z',
    );
    expect(rev.status).toBe(400);
  });

  it('GET /api/prices/stats spanning 400 days -> 400', async () => {
    const res = await request(app.getHttpServer()).get(
      '/api/prices/stats?from=2025-01-01T00:00:00Z&to=2026-02-05T00:00:00Z',
    );
    expect(res.status).toBe(400);
  });
});
