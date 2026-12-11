/**
 * Pre-imported demo manual for the fictional "DW-450" dishwasher, so "Try
 * demo" shows programs, citations and costs without any API calls. Chunks are
 * stored without embeddings (no Voyage key at seed time); full-text retrieval
 * still finds them.
 */
import { readFileSync } from 'node:fs';
import { put } from '@vercel/blob';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { chunkPages } from '../../src/manuals/chunker.js';
import { LocalFileStore } from '../../src/manuals/file-store.local.js';
import { extractPdfPages } from '../../src/manuals/pdf-text.js';
import { programLoad } from '../../src/manuals/program-cost.js';

export const DEMO_APPLIANCE = 'DW-450 dishwasher';
const PDF_URL = new URL('./dw-450-manual.pdf', import.meta.url);

/** The program table on page 3 of the demo PDF. */
export const DEMO_PROGRAMS = [
  {
    name: 'Eco 50°',
    energyKwh: 0.85,
    durationMin: 220,
    quote: 'Eco 50° 0,85 3:40',
  },
  {
    name: 'Auto 45–65°',
    energyKwh: 1.1,
    durationMin: 150,
    quote: 'Auto 45–65° 1,10 2:30',
  },
  {
    name: 'Quick 45°',
    energyKwh: 0.8,
    durationMin: 45,
    quote: 'Quick 45° 0,80 0:45',
  },
  {
    name: 'Intensiv / Intensive 70°',
    energyKwh: null,
    durationMin: 170,
    quote: 'Intensiv / Intensive 70° — 2:50',
  },
];

export async function seedDemoManual(
  prisma: PrismaClient,
  userId: string,
  opts: { filesDir: string; blobToken?: string },
): Promise<void> {
  const existing = await prisma.manualDocument.findFirst({
    where: { userId, appliance: { name: DEMO_APPLIANCE } },
  });
  if (existing) return;

  const bytes = new Uint8Array(readFileSync(PDF_URL));
  const pages = await extractPdfPages(bytes);
  const fileKey = opts.blobToken
    ? (
        await put('demo/dw-450-manual.pdf', Buffer.from(bytes), {
          access: 'private',
          contentType: 'application/pdf',
          token: opts.blobToken,
          allowOverwrite: true,
        })
      ).url
    : await new LocalFileStore(opts.filesDir, () => '').save(bytes);

  const eco = DEMO_PROGRAMS[0];
  const load = programLoad(eco.energyKwh!, eco.durationMin);

  await prisma.$transaction(async (tx) => {
    const appliance =
      (await tx.appliance.findFirst({
        where: { userId, name: DEMO_APPLIANCE },
      })) ??
      (await tx.appliance.create({
        data: {
          userId,
          name: DEMO_APPLIANCE,
          durationMin: load.billedMin,
          powerKw: load.powerKw,
          earliestStart: '18:00',
          latestEnd: '07:00',
          cyclesPerWeek: 4,
        },
      }));
    const doc = await tx.manualDocument.create({
      data: {
        applianceId: appliance.id,
        userId,
        filename: 'dw-450-manual.pdf',
        fileKey,
        pageCount: pages.length,
        embeddingModel: null,
        status: 'READY',
      },
    });
    await tx.manualChunk.createMany({
      data: chunkPages(pages).map((c) => ({
        documentId: doc.id,
        page: c.page,
        index: c.index,
        text: c.text,
        embedding: [],
      })),
    });
    await tx.applianceProgram.deleteMany({
      where: { applianceId: appliance.id },
    });
    let ecoId = '';
    for (const p of DEMO_PROGRAMS) {
      const row = await tx.applianceProgram.create({
        data: {
          applianceId: appliance.id,
          ...p,
          sourcePages: [3],
          origin: 'EXTRACTED',
        },
      });
      if (p === eco) ecoId = row.id;
    }
    await tx.appliance.update({
      where: { id: appliance.id },
      data: {
        selectedProgramId: ecoId,
        durationMin: load.billedMin,
        powerKw: load.powerKw,
      },
    });
  });
}
