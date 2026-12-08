import type { INestApplication } from '@nestjs/common';
import type { AlertDto, AlertEventDto } from '@energy/shared-types';
import request from 'supertest';
import { IngestionService } from '../src/ingestion/ingestion.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  bearer,
  createTestApp,
  fixtureParsed,
  registerAndLogin,
  type TestApp,
} from './e2e-helpers.js';

describe('alerts (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let prisma: PrismaService;
  let a: string;
  let b: string;

  const http = () => request(app.getHttpServer());
  const create = async (token: string, body: object): Promise<AlertDto> =>
    (
      await http()
        .post('/api/alerts')
        .set('Authorization', bearer(token))
        .send(body)
        .expect(201)
    ).body as AlertDto;
  const events = async (token: string, qs = ''): Promise<AlertEventDto[]> =>
    (
      await http()
        .get(`/api/alerts/events${qs}`)
        .set('Authorization', bearer(token))
        .expect(200)
    ).body as AlertEventDto[];

  beforeAll(async () => {
    t = await createTestApp(new Date('2026-12-01T12:00:00Z'));
    app = t.app;
    prisma = app.get(PrismaService);
    a = (await registerAndLogin(app)).token;
    b = (await registerAndLogin(app)).token;
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await prisma.alertEvent.deleteMany();
    await prisma.alert.deleteMany();
    await prisma.pricePoint.deleteMany();
    await prisma.ingestionRun.deleteMany();
    t.fetchPrices.mockReset();
    t.setNow(new Date('2026-12-01T12:00:00Z'));
  });

  it('requires auth', async () => {
    await http().get('/api/alerts').expect(401);
  });

  it('CRUD happy path', async () => {
    const created = await create(a, {
      name: 'Cheap',
      direction: 'BELOW',
      thresholdCt: 12.5,
    });
    expect(created).toMatchObject({
      name: 'Cheap',
      direction: 'BELOW',
      thresholdCt: 12.5,
      active: true,
    });
    expect(typeof created.createdAt).toBe('string');

    const list = (
      await http()
        .get('/api/alerts')
        .set('Authorization', bearer(a))
        .expect(200)
    ).body as AlertDto[];
    expect(list.map((x) => x.id)).toEqual([created.id]);

    const one = await http()
      .get(`/api/alerts/${created.id}`)
      .set('Authorization', bearer(a))
      .expect(200);
    expect((one.body as AlertDto).id).toBe(created.id);

    const patched = (
      await http()
        .patch(`/api/alerts/${created.id}`)
        .set('Authorization', bearer(a))
        .send({ active: false, thresholdCt: 10 })
        .expect(200)
    ).body as AlertDto;
    expect(patched).toMatchObject({
      name: 'Cheap',
      active: false,
      thresholdCt: 10,
    });

    await http()
      .delete(`/api/alerts/${created.id}`)
      .set('Authorization', bearer(a))
      .expect(204);
    await http()
      .get(`/api/alerts/${created.id}`)
      .set('Authorization', bearer(a))
      .expect(404);
  });

  it("another user's alert yields 404 on GET/PATCH/DELETE and is hidden from list", async () => {
    const created = await create(a, {
      name: 'Mine',
      direction: 'ABOVE',
      thresholdCt: 50,
    });
    await http()
      .get(`/api/alerts/${created.id}`)
      .set('Authorization', bearer(b))
      .expect(404);
    await http()
      .patch(`/api/alerts/${created.id}`)
      .set('Authorization', bearer(b))
      .send({ active: false })
      .expect(404);
    await http()
      .delete(`/api/alerts/${created.id}`)
      .set('Authorization', bearer(b))
      .expect(404);
    const list = (
      await http()
        .get('/api/alerts')
        .set('Authorization', bearer(b))
        .expect(200)
    ).body as AlertDto[];
    expect(list).toEqual([]);
    expect(await prisma.alert.count()).toBe(1);
  });

  it('validates input', async () => {
    const post = (body: object) =>
      http().post('/api/alerts').set('Authorization', bearer(a)).send(body);
    await post({ name: 'x', direction: 'SIDEWAYS', thresholdCt: 1 }).expect(
      400,
    );
    await post({ name: '', direction: 'BELOW', thresholdCt: 1 }).expect(400);
    await post({
      name: 'x'.repeat(81),
      direction: 'BELOW',
      thresholdCt: 1,
    }).expect(400);
    await post({ name: 'x', direction: 'BELOW', thresholdCt: 1001 }).expect(
      400,
    );
    await post({ name: 'x', direction: 'BELOW', thresholdCt: -101 }).expect(
      400,
    );
    await post({ name: 'x', direction: 'BELOW' }).expect(400);
    const c = await create(a, {
      name: 'ok',
      direction: 'BELOW',
      thresholdCt: 1,
    });
    await http()
      .patch(`/api/alerts/${c.id}`)
      .set('Authorization', bearer(a))
      .send({ direction: 'NOPE' })
      .expect(400);
  });

  it('ingestion creates events visible in /alerts/events, no duplicates on rerun', async () => {
    const alert = await create(a, {
      name: 'Cheap',
      direction: 'BELOW',
      thresholdCt: 28,
    });
    await create(b, { name: 'B cheap', direction: 'BELOW', thresholdCt: 28 });
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    const ingestion = app.get(IngestionService);
    await ingestion.run();

    const expected = fixtureParsed().points.filter(
      (s) =>
        s.valueCtKwh < 28 && s.startsAt >= new Date('2026-12-01T12:00:00Z'),
    ).length;
    expect(expected).toBeGreaterThan(0);
    const evs = await events(a);
    expect(evs).toHaveLength(expected);
    expect(evs[0]).toMatchObject({ alertId: alert.id, alertName: 'Cheap' });
    expect(typeof evs[0].valueCtKwh).toBe('number');
    const times = evs.map((e) => e.slotStartsAt);
    // newest triggered first, then slot start ascending (one batch shares triggeredAt)
    expect(times).toEqual([...times].sort());
    expect(await events(b)).toHaveLength(expected);

    // rerun: slots no longer new, and skipDuplicates guards anyway
    await ingestion.run();
    expect(await events(a)).toHaveLength(expected);
    expect(await prisma.alertEvent.count()).toBe(expected * 2);
  });

  it('events limit: default ok, 2 respected, above 200 is 400', async () => {
    await create(a, { name: 'All', direction: 'ABOVE', thresholdCt: -100 });
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    await app.get(IngestionService).run();
    expect(await events(a, '?limit=2')).toHaveLength(2);
    await http()
      .get('/api/alerts/events?limit=201')
      .set('Authorization', bearer(a))
      .expect(400);
    await http()
      .get('/api/alerts/events?limit=0')
      .set('Authorization', bearer(a))
      .expect(400);
  });

  it('inactive alert creates no events', async () => {
    const alert = await create(a, {
      name: 'Off',
      direction: 'BELOW',
      thresholdCt: 1000,
    });
    await http()
      .patch(`/api/alerts/${alert.id}`)
      .set('Authorization', bearer(a))
      .send({ active: false })
      .expect(200);
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    await app.get(IngestionService).run();
    expect(await events(a)).toEqual([]);
  });

  describe('immediate evaluation against stored prices', () => {
    const NOW = new Date('2026-12-02T09:00:00+01:00');
    const countBelow = (limit: number) =>
      fixtureParsed().points.filter(
        (p) => p.valueCtKwh < limit && p.startsAt >= NOW,
      ).length;

    const storePrices = async () => {
      t.setNow(NOW);
      t.fetchPrices.mockResolvedValue(fixtureParsed());
      await app.get(IngestionService).run();
    };

    it('create yields events only for future slots below threshold', async () => {
      await storePrices();
      const expected = countBelow(35);
      expect(expected).toBeGreaterThan(0);
      await create(a, { name: 'Now', direction: 'BELOW', thresholdCt: 35 });
      const evs = await events(a, '?limit=200');
      expect(evs).toHaveLength(expected);
      for (const e of evs) {
        expect(new Date(e.slotStartsAt) >= NOW).toBe(true);
        expect(e.valueCtKwh).toBeLessThan(35);
      }
    });

    it('create with no future slots yields none', async () => {
      await storePrices();
      t.setNow(new Date('2026-12-03T00:00:00+01:00'));
      await create(a, { name: 'Late', direction: 'BELOW', thresholdCt: 1000 });
      expect(await events(a)).toEqual([]);
    });

    it('PATCH threshold re-evaluates without duplicating existing events', async () => {
      await storePrices();
      const alert = await create(a, {
        name: 'P',
        direction: 'BELOW',
        thresholdCt: 35,
      });
      const before = await prisma.alertEvent.count();
      expect(before).toBe(countBelow(35));
      await http()
        .patch(`/api/alerts/${alert.id}`)
        .set('Authorization', bearer(a))
        .send({ thresholdCt: 40 })
        .expect(200);
      expect(await prisma.alertEvent.count()).toBe(countBelow(40));
      expect(countBelow(40)).toBeGreaterThan(before);
    });

    it('PATCH active=false does not evaluate', async () => {
      await storePrices();
      const alert = await create(a, {
        name: 'Off',
        direction: 'BELOW',
        thresholdCt: 35,
        active: false,
      });
      expect(await events(a)).toEqual([]);
      await http()
        .patch(`/api/alerts/${alert.id}`)
        .set('Authorization', bearer(a))
        .send({ active: false, thresholdCt: 1000 })
        .expect(200);
      expect(await events(a)).toEqual([]);
    });
  });
});
