import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedDemoManual } from '../prisma/demo/dw-450.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp, seedDemoUser, type TestApp } from './e2e-helpers.js';

describe('demo manual seed (e2e)', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let dir: string;

  beforeAll(async () => {
    t = await createTestApp(new Date('2026-12-02T09:00:00Z'));
    prisma = t.app.get(PrismaService);
    dir = mkdtempSync(join(tmpdir(), 'seed-files-'));
  });
  afterAll(async () => {
    await t.app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('creates the DW-450 appliance with a READY manual, once', async () => {
    const user = await seedDemoUser(prisma);
    await prisma.appliance.deleteMany({ where: { userId: user.id } });

    await seedDemoManual(prisma, user.id, { filesDir: dir });
    await seedDemoManual(prisma, user.id, { filesDir: dir });

    const appliances = await prisma.appliance.findMany({
      where: { userId: user.id, name: 'DW-450 dishwasher' },
      include: { documents: { include: { chunks: true } }, programs: true },
    });
    expect(appliances).toHaveLength(1);
    const [a] = appliances;
    expect(a).toMatchObject({
      earliestStart: '18:00',
      latestEnd: '07:00',
      cyclesPerWeek: 4,
      durationMin: 225,
    });
    expect(a.powerKw.toNumber()).toBe(0.227);
    expect(a.documents).toHaveLength(1);
    const [doc] = a.documents;
    expect(doc).toMatchObject({
      status: 'READY',
      pageCount: 4,
      embeddingModel: null,
    });
    expect(doc.fileKey).toMatch(/^local:[0-9a-f-]{36}\.pdf$/);
    expect(readdirSync(dir)).toHaveLength(1);
    expect(doc.chunks.length).toBeGreaterThanOrEqual(4);
    expect(doc.chunks.every((c) => c.embedding.length === 0)).toBe(true);
    expect(
      doc.chunks.some((c) => c.page === 3 && c.text.includes('0,85')),
    ).toBe(true);

    const byName = Object.fromEntries(a.programs.map((p) => [p.name, p]));
    expect(Object.keys(byName).sort()).toEqual(
      [
        'Auto 45–65°',
        'Eco 50°',
        'Intensiv / Intensive 70°',
        'Quick 45°',
      ].sort(),
    );
    expect(byName['Eco 50°'].energyKwh?.toNumber()).toBe(0.85);
    expect(byName['Intensiv / Intensive 70°'].energyKwh).toBeNull();
    expect(
      a.programs.every(
        (p) => p.origin === 'EXTRACTED' && p.sourcePages.join() === '3',
      ),
    ).toBe(true);
    expect(a.selectedProgramId).toBe(byName['Eco 50°'].id);
  });
});
