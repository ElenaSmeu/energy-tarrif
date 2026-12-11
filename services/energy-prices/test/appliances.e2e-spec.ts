import type { INestApplication } from '@nestjs/common';
import type { ApplianceDto, RecommendationDto } from '@energy/shared-types';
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

describe('appliances (e2e)', () => {
  let t: TestApp;
  let app: INestApplication;
  let prisma: PrismaService;
  let a: string;
  let b: string;

  const http = () => request(app.getHttpServer());
  const body = (o: object = {}) => ({
    name: 'Dishwasher',
    durationMin: 120,
    powerKw: 2,
    earliestStart: '00:00',
    latestEnd: '06:00',
    ...o,
  });
  const create = async (token: string, o: object = {}) =>
    (
      await http()
        .post('/api/appliances')
        .set('Authorization', bearer(token))
        .send(body(o))
        .expect(201)
    ).body as ApplianceDto;

  beforeAll(async () => {
    t = await createTestApp(new Date('2026-12-02T09:00:00Z'));
    app = t.app;
    prisma = app.get(PrismaService);
    a = (await registerAndLogin(app)).token;
    b = (await registerAndLogin(app)).token;
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await prisma.appliance.deleteMany();
    await prisma.alertEvent.deleteMany();
    await prisma.alert.deleteMany();
    await prisma.pricePoint.deleteMany();
    await prisma.ingestionRun.deleteMany();
    t.fetchPrices.mockReset();
    t.setNow(new Date('2026-12-02T09:00:00Z'));
  });

  const ingest = async () => {
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    t.setNow(new Date('2026-12-01T12:00:00Z'));
    await app.get(IngestionService).run();
    t.setNow(new Date('2026-12-02T09:00:00Z'));
  };

  it('requires auth', async () => {
    await http().get('/api/appliances').expect(401);
  });

  it('CRUD', async () => {
    const created = await create(a);
    expect(created).toEqual({
      id: created.id,
      ...body(),
      selectedProgramId: null,
      cyclesPerWeek: 3,
      hasManual: false,
    });
    const auth = { Authorization: bearer(a) };
    expect((await http().get('/api/appliances').set(auth)).body).toEqual([
      created,
    ]);
    expect(
      (await http().get(`/api/appliances/${created.id}`).set(auth).expect(200))
        .body,
    ).toEqual(created);
    const patched = await http()
      .patch(`/api/appliances/${created.id}`)
      .set(auth)
      .send({ name: 'Washer', powerKw: 1.5 })
      .expect(200);
    expect(patched.body).toEqual({ ...created, name: 'Washer', powerKw: 1.5 });
    await http().delete(`/api/appliances/${created.id}`).set(auth).expect(204);
    await http().get(`/api/appliances/${created.id}`).set(auth).expect(404);
  });

  it("user B gets 404 on A's appliance for every route", async () => {
    const x = await create(a);
    const auth = { Authorization: bearer(b) };
    const url = `/api/appliances/${x.id}`;
    await http().get(url).set(auth).expect(404);
    await http().patch(url).set(auth).send({ name: 'x' }).expect(404);
    await http().delete(url).set(auth).expect(404);
    await http().get(`${url}/recommendation`).set(auth).expect(404);
    expect((await http().get('/api/appliances').set(auth)).body).toEqual([]);
    await http()
      .get(url)
      .set({ Authorization: bearer(a) })
      .expect(200);
  });

  it('rejects duration longer than the window (create, patch)', async () => {
    await http()
      .post('/api/appliances')
      .set('Authorization', bearer(a))
      .send(
        body({ durationMin: 600, earliestStart: '18:00', latestEnd: '22:00' }),
      )
      .expect(400);
    const x = await create(a);
    await http()
      .patch(`/api/appliances/${x.id}`)
      .set('Authorization', bearer(a))
      .send({ durationMin: 480 })
      .expect(400);
    await http()
      .patch(`/api/appliances/${x.id}`)
      .set('Authorization', bearer(a))
      .send({ latestEnd: '01:00' })
      .expect(400);
  });

  it('allows duration equal to window length', async () => {
    await create(a, {
      durationMin: 240,
      earliestStart: '18:00',
      latestEnd: '22:00',
    });
  });

  it('validates fields and rejects null on patch', async () => {
    const auth = { Authorization: bearer(a) };
    for (const o of [
      { name: '' },
      { durationMin: 20 },
      { durationMin: 0 },
      { powerKw: 0 },
      { powerKw: 51 },
      { earliestStart: '24:00' },
      { latestEnd: '9:00' },
    ]) {
      await http().post('/api/appliances').set(auth).send(body(o)).expect(400);
    }
    const x = await create(a);
    await http()
      .patch(`/api/appliances/${x.id}`)
      .set(auth)
      .send({ name: null })
      .expect(400);
  });

  describe('recommendation', () => {
    it('returns the cheapest window for the fixture day', async () => {
      await ingest();
      t.setNow(new Date('2026-12-01T12:00:00Z'));
      const x = await create(a);
      const res = await http()
        .get(`/api/appliances/${x.id}/recommendation?date=2026-12-02`)
        .set('Authorization', bearer(a))
        .expect(200);
      expect(res.body as RecommendationDto).toEqual({
        startsAt: '2026-12-02T00:00:00.000Z',
        endsAt: '2026-12-02T02:00:00.000Z',
        avgCtKwh: 27.307,
        estimatedCostCt: 109.23,
      });
    });

    it('defaults to Vienna today from the clock', async () => {
      await ingest();
      t.setNow(new Date('2026-12-01T23:00:00Z')); // 00:00 Vienna on 2026-12-02, exactly on a boundary
      const x = await create(a);
      const res = await http()
        .get(`/api/appliances/${x.id}/recommendation`)
        .set('Authorization', bearer(a))
        .expect(200);
      expect((res.body as RecommendationDto).startsAt).toBe(
        '2026-12-02T00:00:00.000Z',
      );
    });

    it('clamps the start to now rounded up to 15 minutes', async () => {
      await ingest();
      t.setNow(new Date('2026-12-02T00:10:00Z')); // 01:10 Vienna -> earliest start 01:15 local = 00:15Z
      const x = await create(a);
      const res = await http()
        .get(`/api/appliances/${x.id}/recommendation?date=2026-12-02`)
        .set('Authorization', bearer(a))
        .expect(200);
      const r = res.body as RecommendationDto;
      const earliest = Date.parse('2026-12-02T00:15:00Z');
      expect(Date.parse(r.startsAt)).toBeGreaterThanOrEqual(earliest);
      // Hourly 27.374, 27.602, 27.012, 27.610, 27.504, 29.287 (00:00Z..): from 00:15Z the cheapest 2h is 01:00Z-03:00Z
      // or a quarter-hour shift thereof; it must end by 05:00Z and be no cheaper than any other allowed start.
      expect(Date.parse(r.endsAt) - Date.parse(r.startsAt)).toBe(120 * 60_000);
      expect(Date.parse(r.endsAt)).toBeLessThanOrEqual(
        Date.parse('2026-12-02T05:00:00Z'),
      );
      const unclamped = 27.307; // cheapest 00:00-02:00 average, no longer allowed
      expect(r.avgCtKwh).toBeGreaterThan(unclamped);
    });

    it('409 when the allowed window has already passed', async () => {
      await ingest();
      const x = await create(a); // clock is 10:00 Vienna, window 00:00-06:00
      const res = await http()
        .get(`/api/appliances/${x.id}/recommendation?date=2026-12-02`)
        .set('Authorization', bearer(a))
        .expect(409);
      expect((res.body as { message: string }).message).toBe(
        'Allowed window for 2026-12-02 has already passed',
      );
    });

    it('409 when prices are not available for the date', async () => {
      await ingest();
      const x = await create(a);
      const res = await http()
        .get(`/api/appliances/${x.id}/recommendation?date=2026-12-10`)
        .set('Authorization', bearer(a))
        .expect(409);
      expect((res.body as { message: string }).message).toBe(
        'Prices not yet available for 2026-12-10',
      );
    });

    it('400 for malformed or impossible dates', async () => {
      const x = await create(a);
      for (const d of ['2026-13-01', '2026-02-30', 'tomorrow', '2026-1-1']) {
        await http()
          .get(`/api/appliances/${x.id}/recommendation?date=${d}`)
          .set('Authorization', bearer(a))
          .expect(400);
      }
    });
  });
});
