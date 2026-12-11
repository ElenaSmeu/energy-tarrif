import { readFileSync } from 'node:fs';
import { JwtService } from '@nestjs/jwt';
import type {
  ManualDocumentDto,
  ManualImportResultDto,
} from '@energy/shared-types';
import { PDFDocument } from 'pdf-lib';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import {
  AiRefusalError,
  EMBEDDER,
  type ExtractionChunk,
  FILE_STORE,
  LLM_CLIENT,
  type RawExtraction,
} from '../src/manuals/ports.js';
import {
  bearer,
  createTestApp,
  registerAndLogin,
  type TestApp,
} from './e2e-helpers.js';
import { FakeEmbedder, FakeLlm, MemoryFileStore } from './fakes.js';

const FRIEND = 'friend-import@example.com';
const ENV_KEYS = ['ANTHROPIC_API_KEY', 'VOYAGE_API_KEY', 'AI_ALLOWED_EMAILS'];
const demoPdf = () =>
  new Uint8Array(
    readFileSync(new URL('../prisma/demo/dw-450-manual.pdf', import.meta.url)),
  );

/** The four demo programs, citing the chunk ids that are on page 3. */
export function demoExtraction(chunks: ExtractionChunk[]): RawExtraction {
  const p3 = chunks.filter((c) => c.page === 3).map((c) => c.id);
  const p4 = chunks.filter((c) => c.page === 4).map((c) => c.id);
  const prog = (
    name: string,
    energyKwh: number | null,
    durationMin: number,
  ) => ({
    name,
    energyKwh,
    durationMin,
    sourceChunkIds: p3,
    quote: name,
  });
  return {
    applianceType: 'dishwasher',
    programs: [
      prog('Eco 50°', 0.85, 220),
      prog('Auto 45–65°', 1.1, 150),
      prog('Quick 45°', 0.8, 45),
      prog('Intensiv / Intensive 70°', null, 170),
    ],
    standbyW: { value: 0.5, sourceChunkIds: p4 },
    ratedPowerKw: { value: 2, sourceChunkIds: p4 },
    notes: [],
  };
}

describe('manual import (e2e)', () => {
  let t: TestApp;
  let prisma: PrismaService;
  let files: MemoryFileStore;
  let embedder: FakeEmbedder;
  let llm: FakeLlm;
  let friend: string;
  let other: string;
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  const http = () => request(t.app.getHttpServer());

  const putPdf = (bytes: Uint8Array = demoPdf()) => files.save(bytes);
  const importAs = (token: string, body: object, applianceId?: string) =>
    http()
      .post(
        applianceId
          ? `/api/appliances/${applianceId}/manuals`
          : '/api/appliances/import',
      )
      .set('Authorization', bearer(token))
      .send(body);

  beforeAll(async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-test';
    process.env.VOYAGE_API_KEY = 'pa-test';
    process.env.AI_ALLOWED_EMAILS = FRIEND;
    files = new MemoryFileStore();
    embedder = new FakeEmbedder();
    llm = new FakeLlm(demoExtraction);
    t = await createTestApp(new Date('2026-12-02T09:00:00Z'), [
      { provide: EMBEDDER, useValue: embedder },
      { provide: LLM_CLIENT, useValue: llm },
      { provide: FILE_STORE, useValue: files },
    ]);
    prisma = t.app.get(PrismaService);
    friend = (await registerAndLogin(t.app, FRIEND)).token;
    other = (await registerAndLogin(t.app)).token;
  });
  afterAll(async () => {
    await t.app.close();
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });
  beforeEach(async () => {
    await prisma.appliance.deleteMany();
    await prisma.aiUsage.deleteMany();
    files.files.clear();
    embedder.calls = [];
    llm.extractCalls = [];
    llm.extractImpl = demoExtraction;
  });

  it('imports a manual into a new appliance with cited programs', async () => {
    const fileKey = await putPdf();
    const res = await importAs(friend, {
      fileKey,
      filename: 'dw-450-manual.pdf',
    }).expect(201);
    const body = res.body as ManualImportResultDto;

    expect(body.programs).toHaveLength(4);
    const eco = body.programs.find((p) => p.name === 'Eco 50°')!;
    expect(eco).toMatchObject({
      energyKwh: 0.85,
      durationMin: 220,
      sourcePages: [3],
      complete: true,
      origin: 'EXTRACTED',
    });
    expect(
      body.programs.find((p) => p.name.startsWith('Intensiv'))!.complete,
    ).toBe(false);
    expect(body.appliance).toMatchObject({
      name: 'dw-450-manual',
      durationMin: 225,
      powerKw: 0.227,
      selectedProgramId: eco.id,
      hasManual: true,
    });
    expect(body.document).toMatchObject({
      status: 'READY',
      pageCount: 4,
      error: null,
    });
    expect(body.standbyW).toBe(0.5);
    expect(await prisma.aiUsage.count({ where: { kind: 'IMPORT' } })).toBe(1);
    expect(embedder.calls[0].kind).toBe('document');
    const chunks = await prisma.manualChunk.findMany();
    expect(chunks.every((c) => c.embedding.length === 64)).toBe(true);

    const list = await http()
      .get(`/api/appliances/${body.appliance.id}/manuals`)
      .set('Authorization', bearer(friend))
      .expect(200);
    expect((list.body as ManualDocumentDto[]).map((d) => d.id)).toEqual([
      body.document.id,
    ]);
  });

  it('keeps programs the user edited when re-importing', async () => {
    const first = (
      await importAs(friend, {
        fileKey: await putPdf(),
        filename: 'm.pdf',
      }).expect(201)
    ).body as ManualImportResultDto;
    const eco = first.programs.find((p) => p.name === 'Eco 50°')!;
    await prisma.applianceProgram.update({
      where: { id: eco.id },
      data: { origin: 'USER', energyKwh: 0.9 },
    });
    const second = (
      await importAs(
        friend,
        { fileKey: await putPdf(), filename: 'm.pdf' },
        first.appliance.id,
      ).expect(201)
    ).body as ManualImportResultDto;
    const ecos = second.programs.filter(
      (p) => p.name.toLowerCase() === 'eco 50°',
    );
    expect(ecos).toHaveLength(1);
    expect(ecos[0]).toMatchObject({
      id: eco.id,
      energyKwh: 0.9,
      origin: 'USER',
    });
    expect(second.programs).toHaveLength(4);
  });

  it('rejects a PDF without a text layer', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const fileKey = await putPdf(await doc.save());
    const res = await importAs(friend, {
      fileKey,
      filename: 'scan.pdf',
    }).expect(422);
    expect(res.body.message).toBe('This PDF has no text layer (scanned?)');
    expect(llm.extractCalls).toHaveLength(0);
    const docs = await prisma.manualDocument.findMany();
    expect(docs.map((d) => d.status)).toEqual(['FAILED']);
  });

  it('rejects a file key the store does not own, and non-PDF names', async () => {
    await importAs(friend, {
      fileKey: 'https://evil.example/x.pdf',
      filename: 'x.pdf',
    }).expect(400);
    await importAs(friend, {
      fileKey: await putPdf(),
      filename: 'x.exe',
    }).expect(400);
  });

  it('403 for users not on the allowlist, without calling AI services', async () => {
    await importAs(other, {
      fileKey: await putPdf(),
      filename: 'm.pdf',
    }).expect(403);
    expect(embedder.calls).toHaveLength(0);
    expect(llm.extractCalls).toHaveLength(0);
  });

  it("404 when attaching to another user's appliance", async () => {
    const mine = (
      await importAs(friend, {
        fileKey: await putPdf(),
        filename: 'm.pdf',
      }).expect(201)
    ).body as ManualImportResultDto;
    await http()
      .get(`/api/appliances/${mine.appliance.id}/manuals`)
      .set('Authorization', bearer(other))
      .expect(404);
  });

  it('marks the document FAILED when Claude refuses', async () => {
    llm.extractImpl = () => {
      throw new AiRefusalError('refused');
    };
    const res = await importAs(friend, {
      fileKey: await putPdf(),
      filename: 'm.pdf',
    }).expect(422);
    expect(res.body.message).toBe("Couldn't process this document");
    const docs = await prisma.manualDocument.findMany();
    expect(docs.map((d) => d.status)).toEqual(['FAILED']);
  });

  it('uploads locally, then imports the stored file', async () => {
    const up = await http()
      .post('/api/manuals/local-upload')
      .set('Authorization', bearer(friend))
      .attach('file', Buffer.from(demoPdf()), {
        filename: 'm.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    expect(up.body.fileKey).toMatch(/^local:/);
    await importAs(friend, {
      fileKey: up.body.fileKey,
      filename: 'm.pdf',
    }).expect(201);
  });

  it('rejects local uploads from users not on the allowlist', async () => {
    await http()
      .post('/api/manuals/local-upload')
      .set('Authorization', bearer(other))
      .attach('file', Buffer.from(demoPdf()), {
        filename: 'm.pdf',
        contentType: 'application/pdf',
      })
      .expect(403);
    expect(files.files.size).toBe(0);
  });

  it('serves the PDF through a signed link, only to the owner', async () => {
    const r = (
      await importAs(friend, {
        fileKey: await putPdf(),
        filename: 'm.pdf',
      }).expect(201)
    ).body as ManualImportResultDto;
    await http()
      .get(`/api/manuals/${r.document.id}/link`)
      .set('Authorization', bearer(other))
      .expect(404);
    const link = await http()
      .get(`/api/manuals/${r.document.id}/link`)
      .set('Authorization', bearer(friend))
      .expect(200);
    expect(typeof link.body.url).toBe('string');

    const doc = await prisma.manualDocument.findUniqueOrThrow({
      where: { id: r.document.id },
    });
    const jwt = t.app.get(JwtService, { strict: false });
    const token = jwt.sign({ fileKey: doc.fileKey, purpose: 'manual-file' });
    const id = doc.fileKey.slice('local:'.length, -'.pdf'.length);
    const pdf = await http()
      .get(`/api/manuals/files/${id}?token=${token}`)
      .expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    await http().get(`/api/manuals/files/${id}?token=nope`).expect(401);
    const wrongPurpose = jwt.sign({ fileKey: doc.fileKey });
    await http()
      .get(`/api/manuals/files/${id}?token=${wrongPurpose}`)
      .expect(401);
  });

  it('deletes stored files when the appliance is deleted', async () => {
    const r = (
      await importAs(friend, {
        fileKey: await putPdf(),
        filename: 'm.pdf',
      }).expect(201)
    ).body as ManualImportResultDto;
    expect(files.files.size).toBe(1);
    await http()
      .delete(`/api/appliances/${r.appliance.id}`)
      .set('Authorization', bearer(friend))
      .expect(204);
    expect(files.files.size).toBe(0);
  });
});
