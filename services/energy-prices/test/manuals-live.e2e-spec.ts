import { readFileSync } from 'node:fs';
import type { ManualImportResultDto } from '@energy/shared-types';
import request from 'supertest';
import { FILE_STORE } from '../src/manuals/ports.js';
import {
  bearer,
  createTestApp,
  registerAndLogin,
  type TestApp,
} from './e2e-helpers.js';
import { MemoryFileStore } from './fakes.js';

/**
 * Real Voyage + Claude against the demo manual. Paid calls: runs only with
 * RUN_LIVE_AI=1 and both API keys set. Files stay in memory.
 */
const live =
  process.env.RUN_LIVE_AI === '1' &&
  !!process.env.ANTHROPIC_API_KEY &&
  !!process.env.VOYAGE_API_KEY;

describe.skipIf(!live)('manual import, live AI (e2e)', () => {
  const EMAIL = 'live-check@example.com';
  let t: TestApp;
  let files: MemoryFileStore;
  let saved: string | undefined;

  beforeAll(async () => {
    saved = process.env.AI_ALLOWED_EMAILS;
    process.env.AI_ALLOWED_EMAILS = EMAIL;
    files = new MemoryFileStore();
    t = await createTestApp(new Date(), [
      { provide: FILE_STORE, useValue: files },
    ]);
  });
  afterAll(async () => {
    await t?.app.close();
    if (saved === undefined) delete process.env.AI_ALLOWED_EMAILS;
    else process.env.AI_ALLOWED_EMAILS = saved;
  });

  it('extracts Eco 50° with its page from the demo PDF', async () => {
    const { token } = await registerAndLogin(t.app, EMAIL);
    const pdf = readFileSync(
      new URL('../prisma/demo/dw-450-manual.pdf', import.meta.url),
    );
    const fileKey = await files.save(new Uint8Array(pdf));
    const res = await request(t.app.getHttpServer())
      .post('/api/appliances/import')
      .set('Authorization', bearer(token))
      .send({ fileKey, filename: 'dw-450-manual.pdf' })
      .expect(201);
    const eco = (res.body as ManualImportResultDto).programs.find((p) =>
      /eco/i.test(p.name),
    );
    expect(eco).toMatchObject({ energyKwh: 0.85, durationMin: 220 });
    expect(eco!.sourcePages).toContain(3);
  }, 120_000);
});
