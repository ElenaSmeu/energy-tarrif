import type {
  ApplianceDto,
  ApplianceProgramDto,
  ProgramCostDto,
} from '@energy/shared-types';
import request from 'supertest';
import { IngestionService } from '../src/ingestion/ingestion.service.js';
import { runCostCt } from '../src/manuals/program-cost.js';
import { ProgramsService } from '../src/manuals/programs.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  bearer,
  createTestApp,
  fixtureParsed,
  registerAndLogin,
  type TestApp,
} from './e2e-helpers.js';

const NOW = new Date('2026-12-02T09:00:00Z'); // 10:00 Vienna

describe('appliance programs and costs (e2e)', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let a: { token: string; user: { id: string } };
  let b: { token: string; user: { id: string } };
  let applianceId: string;
  let ecoId: string;
  let intensiveId: string;
  const http = () => request(t.app.getHttpServer());
  const auth = () => ({ Authorization: bearer(a.token) });

  const ingest = async () => {
    t.fetchPrices.mockResolvedValue(fixtureParsed());
    t.setNow(new Date('2026-12-01T12:00:00Z'));
    await t.app.get(IngestionService).run();
    t.setNow(NOW);
  };
  const costs = async (token = a.token, query = '') =>
    (
      await http()
        .get(`/api/appliances/${applianceId}/programs/costs${query}`)
        .set('Authorization', bearer(token))
        .expect(200)
    ).body as ProgramCostDto[];

  beforeAll(async () => {
    t = await createTestApp(NOW);
    prisma = t.app.get(PrismaService);
    a = await registerAndLogin(t.app);
    b = await registerAndLogin(t.app);
  });
  afterAll(async () => {
    await t.app.close();
  });
  beforeEach(async () => {
    await prisma.appliance.deleteMany();
    await prisma.pricePoint.deleteMany();
    await prisma.ingestionRun.deleteMany();
    t.setNow(NOW);
    const app = await prisma.appliance.create({
      data: {
        userId: a.user.id,
        name: 'DW',
        durationMin: 60,
        powerKw: 1,
        // 10:00–24:00 Vienna = 09:00Z–23:00Z on the fixture day
        earliestStart: '10:00',
        latestEnd: '00:00',
      },
    });
    applianceId = app.id;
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
    intensiveId = (
      await prisma.applianceProgram.create({
        data: {
          applianceId,
          name: 'Intensive 70°',
          energyKwh: null,
          durationMin: 170,
          sourcePages: [3],
          origin: 'EXTRACTED',
        },
      })
    ).id;
  });

  it('lists programs', async () => {
    const res = await http()
      .get(`/api/appliances/${applianceId}/programs`)
      .set(auth())
      .expect(200);
    const list = res.body as ApplianceProgramDto[];
    expect(list.map((p) => [p.name, p.complete])).toEqual([
      ['Eco 50°', true],
      ['Intensive 70°', false],
    ]);
  });

  it('prices a run now and the cheapest run from stored prices', async () => {
    await ingest();
    const slots = (await prisma.pricePoint.findMany()).map((p) => ({
      startsAt: p.startsAt,
      valueCtKwh: Number(p.valueCtKwh),
    }));
    const expectedNow = runCostCt(slots, NOW, 225, 0.227);
    expect(expectedNow).not.toBeNull();

    const [eco, intensive] = await costs();
    expect(eco.programId).toBe(ecoId);
    expect(eco.nowCt).toBe(expectedNow);
    expect(eco.cheapest).not.toBeNull();
    expect(eco.cheapest!.estimatedCostCt).toBeLessThanOrEqual(eco.nowCt!);
    expect(new Date(eco.cheapest!.startsAt).getTime()).toBeGreaterThanOrEqual(
      NOW.getTime(),
    );
    // Only today's prices are stored: no full past day yet.
    expect(eco).toMatchObject({ monthlyCt: null, basisDays: 0 });
    expect(intensive).toEqual({
      programId: intensiveId,
      nowCt: null,
      cheapest: null,
      monthlyCt: null,
      basisDays: 0,
    });
  });

  it('bases the monthly estimate on stored past days', async () => {
    await ingest();
    t.setNow(new Date('2026-12-03T09:00:00Z'));
    const [eco] = await costs(a.token, '?date=2026-12-02');
    expect(eco.basisDays).toBe(1);
    expect(Number.isFinite(eco.monthlyCt)).toBe(true);
    expect(eco.nowCt).toBeNull(); // no prices for Dec 3
    expect(eco.cheapest).toBeNull(); // Dec 2's window is in the past
  });

  it('returns nulls, not errors, without prices', async () => {
    const [eco] = await costs();
    expect(eco).toEqual({
      programId: ecoId,
      nowCt: null,
      cheapest: null,
      monthlyCt: null,
      basisDays: 0,
    });
  });

  it('PATCH marks a program as USER and reapplies the selected load', async () => {
    await prisma.appliance.update({
      where: { id: applianceId },
      data: { selectedProgramId: ecoId },
    });
    const res = await http()
      .patch(`/api/appliances/${applianceId}/programs/${ecoId}`)
      .set(auth())
      .send({ energyKwh: 1, durationMin: 60 })
      .expect(200);
    expect(res.body).toMatchObject({
      origin: 'USER',
      energyKwh: 1,
      durationMin: 60,
      complete: true,
    });
    const app = await prisma.appliance.findUniqueOrThrow({
      where: { id: applianceId },
    });
    expect(app.durationMin).toBe(60);
    expect(app.powerKw.toNumber()).toBe(1);
  });

  it('rejects invalid program edits', async () => {
    await http()
      .patch(`/api/appliances/${applianceId}/programs/${ecoId}`)
      .set(auth())
      .send({ energyKwh: -1 })
      .expect(400);
  });

  it('selects only complete programs and applies their load', async () => {
    await http()
      .post(`/api/appliances/${applianceId}/programs/${intensiveId}/select`)
      .set(auth())
      .expect(400);
    const res = await http()
      .post(`/api/appliances/${applianceId}/programs/${ecoId}/select`)
      .set(auth())
      .expect(201);
    expect(res.body as ApplianceDto).toMatchObject({
      selectedProgramId: ecoId,
      durationMin: 225,
      powerKw: 0.227,
    });
  });

  it('accepts cyclesPerWeek 1–21 on the appliance', async () => {
    const res = await http()
      .patch(`/api/appliances/${applianceId}`)
      .set(auth())
      .send({ cyclesPerWeek: 7 })
      .expect(200);
    expect(res.body.cyclesPerWeek).toBe(7);
    await http()
      .patch(`/api/appliances/${applianceId}`)
      .set(auth())
      .send({ cyclesPerWeek: 22 })
      .expect(400);
  });

  it('404 for another user', async () => {
    const other = { Authorization: bearer(b.token) };
    await http()
      .get(`/api/appliances/${applianceId}/programs`)
      .set(other)
      .expect(404);
    await http()
      .get(`/api/appliances/${applianceId}/programs/costs`)
      .set(other)
      .expect(404);
    await http()
      .patch(`/api/appliances/${applianceId}/programs/${ecoId}`)
      .set(other)
      .send({ name: 'x' })
      .expect(404);
    await http()
      .post(`/api/appliances/${applianceId}/programs/${ecoId}/select`)
      .set(other)
      .expect(404);
  });

  it('estimateCost prices a program at a start time or at the cheapest slot', async () => {
    await ingest();
    const svc = t.app.get(ProgramsService);
    const at = await svc.estimateCost(a.user.id, applianceId, {
      programId: ecoId,
      startAt: '2026-12-02T09:07:00Z',
    });
    expect(at).toMatchObject({
      startsAt: '2026-12-02T09:15:00.000Z',
      billedMin: 225,
      powerKw: 0.227,
    });
    expect(typeof (at as { costCt: number }).costCt).toBe('number');
    const cheapest = await svc.estimateCost(a.user.id, applianceId, {
      energyKwh: 1,
      durationMin: 60,
    });
    expect(cheapest).toMatchObject({ billedMin: 60, powerKw: 1 });
    await expect(
      svc.estimateCost(b.user.id, applianceId, { programId: ecoId }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      svc.estimateCost(a.user.id, applianceId, { programId: intensiveId }),
    ).rejects.toMatchObject({ status: 400 });
  });
});
