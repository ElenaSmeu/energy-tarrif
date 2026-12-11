import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { extractPdfPages, PdfPageLimitError } from './pdf-text.js';

const demo = () =>
  new Uint8Array(
    readFileSync(
      new URL('../../prisma/demo/dw-450-manual.pdf', import.meta.url),
    ),
  );

describe('extractPdfPages', () => {
  it('returns one string per page of the demo manual', async () => {
    const pages = await extractPdfPages(demo());
    expect(pages).toHaveLength(4);
    expect(pages[2]).toContain('0,85');
    expect(pages[2]).toContain('Eco 50°');
  });

  it('rejects PDFs over 150 pages', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 151; i++) doc.addPage();
    await expect(extractPdfPages(await doc.save())).rejects.toBeInstanceOf(
      PdfPageLimitError,
    );
  });
});
