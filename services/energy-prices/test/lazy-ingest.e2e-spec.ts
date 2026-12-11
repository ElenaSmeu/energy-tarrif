import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp, fixtureParsed, type TestApp } from './e2e-helpers.js';

const EVENING = new Date('2026-12-02T17:00:00Z'); // 18:00 Vienna
const MORNING = new Date('2026-12-02T09:00:00Z');

async function reset(t: TestApp) {
  const prisma = t.app.get(PrismaService);
  await prisma.pricePoint.deleteMany();
  await prisma.ingestionRun.deleteMany();
  t.fetchPrices.mockReset();
  // A run that stores nothing, so tomorrow stays missing.
  t.fetchPrices.mockResolvedValue({ ...fixtureParsed(), points: [] });
}

describe('lazy ingestion (e2e)', () => {
  describe('with LAZY_INGEST=true', () => {
    let t: TestApp;
    const saved = process.env.LAZY_INGEST;

    beforeAll(async () => {
      process.env.LAZY_INGEST = 'true';
      t = await createTestApp(EVENING);
    });
    afterAll(async () => {
      await t.app.close();
      if (saved === undefined) delete process.env.LAZY_INGEST;
      else process.env.LAZY_INGEST = saved;
    });
    beforeEach(async () => {
      await reset(t);
      t.setNow(EVENING);
    });

    it('fetches once for two requests in a row (throttle)', async () => {
      const server = t.app.getHttpServer();
      await request(server).get('/api/prices/today').expect(200);
      await request(server).get('/api/prices/today').expect(200);
      expect(t.fetchPrices).toHaveBeenCalledTimes(1);
    });

    it('fetches once for concurrent requests', async () => {
      const server = t.app.getHttpServer();
      await Promise.all([
        request(server).get('/api/prices/today').expect(200),
        request(server).get('/api/prices/today').expect(200),
        request(server).get('/api/prices/today').expect(200),
      ]);
      expect(t.fetchPrices).toHaveBeenCalledTimes(1);
    });

    it('throttles after a failed run too', async () => {
      t.fetchPrices.mockRejectedValue(new Error('upstream down'));
      const server = t.app.getHttpServer();
      await request(server).get('/api/prices/today').expect(200);
      await request(server).get('/api/prices/today').expect(200);
      expect(t.fetchPrices).toHaveBeenCalledTimes(1);
      const runs = await t.app.get(PrismaService).ingestionRun.findMany();
      expect(runs.map((r) => r.status)).toContain('FAILED');
    });

    it('does not fetch before 17:30 Vienna', async () => {
      t.setNow(MORNING);
      await request(t.app.getHttpServer()).get('/api/prices/today').expect(200);
      expect(t.fetchPrices).not.toHaveBeenCalled();
    });
  });

  describe('with LAZY_INGEST unset', () => {
    let t: TestApp;
    const saved = process.env.LAZY_INGEST;

    beforeAll(async () => {
      delete process.env.LAZY_INGEST;
      t = await createTestApp(EVENING);
    });
    afterAll(async () => {
      await t.app.close();
      if (saved !== undefined) process.env.LAZY_INGEST = saved;
    });

    it('never fetches', async () => {
      await reset(t);
      await request(t.app.getHttpServer()).get('/api/prices/today').expect(200);
      expect(t.fetchPrices).not.toHaveBeenCalled();
    });
  });
});
