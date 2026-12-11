import { extractText, getDocumentProxy } from 'unpdf';

export const MAX_PAGES = 150;

export class PdfPageLimitError extends Error {
  constructor(pages: number) {
    super(`PDF has ${pages} pages; the limit is ${MAX_PAGES}`);
  }
}

/** Text of each page (index 0 = page 1). */
export async function extractPdfPages(bytes: Uint8Array): Promise<string[]> {
  // pdf.js may transfer the buffer; work on a copy so callers keep theirs.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  if (pdf.numPages > MAX_PAGES) throw new PdfPageLimitError(pdf.numPages);
  const { text } = await extractText(pdf, { mergePages: false });
  return text;
}
