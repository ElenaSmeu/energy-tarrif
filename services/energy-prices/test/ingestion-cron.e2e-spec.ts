import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp, fixtureParsed, type TestApp } from './e2e-helpers.js';

const NOW = new Date('2026-12-01T12:00:00Z');

describe('ingestion cron (e2e)', () => {
  describe('with CRON_SECRET set', () => {
    let t: TestApp;
    const saved = process.env.CRON_SECRET;

    beforeAll(async () => {
      process.env.CRON_SECRET = 's3cret';
      t = await createTestApp(NOW);
    });
    afterAll(async () => {
      await t.app.close();
      if (saved === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = saved;
    });
    beforeEach(async () => {
      const prisma = t.app.get(PrismaService);
      await prisma.pricePoint.deleteMany();
      await prisma.ingestionRun.deleteMany();
      t.fetchPrices.mockReset();
      t.fetchPrices.mockResolvedValue(fixtureParsed());
    });

    it('rejects a request without Authorization', async () => {
      await request(t.app.getHttpServer())
        .get('/api/ingestion/cron')
        .expect(401);
      expect(t.fetchPrices).not.toHaveBeenCalled();
    });

    it('rejects a wrong secret', async () => {
      await request(t.app.getHttpServer())
        .get('/api/ingestion/cron')
        .set('Authorization', 'Bearer wrong')
        .expect(401);
      expect(t.fetchPrices).not.toHaveBeenCalled();
    });

    it('runs ingestion with the right secret', async () => {
      const res = await request(t.app.getHttpServer())
        .get('/api/ingestion/cron')
        .set('Authorization', 'Bearer s3cret')
        .expect(200);
      expect(res.body.status).toBe('SUCCESS');
      expect(res.body.rowsUpserted).toBeGreaterThan(0);
    });
  });

  describe('with CRON_SECRET unset', () => {
    let t: TestApp;
    const saved = process.env.CRON_SECRET;

    beforeAll(async () => {
      delete process.env.CRON_SECRET;
      t = await createTestApp(NOW);
    });
    afterAll(async () => {
      await t.app.close();
      if (saved !== undefined) process.env.CRON_SECRET = saved;
    });

    it('returns 503 and never ingests', async () => {
      await request(t.app.getHttpServer())
        .get('/api/ingestion/cron')
        .set('Authorization', 'Bearer anything')
        .expect(503);
      expect(t.fetchPrices).not.toHaveBeenCalled();
    });
  });
});
