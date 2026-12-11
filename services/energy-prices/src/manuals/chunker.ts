export interface Chunk {
  page: number; // 1-based
  index: number; // global, increasing
  text: string;
}

const normalize = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v ]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Best cut in text[start, hardEnd): paragraph break, then sentence end, then hard cut. */
function findCut(
  text: string,
  start: number,
  hardEnd: number,
  size: number,
): number {
  const minCut = start + Math.floor(size / 2);
  const window = text.slice(start, hardEnd);
  const para = window.lastIndexOf('\n\n');
  if (para >= 0 && start + para >= minCut) return start + para;
  let sentence = -1;
  for (const m of window.matchAll(/[.!?](?=\s)/g)) sentence = m.index + 1;
  if (sentence >= 0 && start + sentence >= minCut) return start + sentence;
  return hardEnd;
}

/**
 * Splits page texts into page-tagged chunks of at most `size` chars. Chunks
 * never cross pages (so citations stay exact); consecutive chunks of a page
 * overlap by about `overlap` chars, starting on a word boundary.
 */
export function chunkPages(
  pages: string[],
  opts: { size?: number; overlap?: number } = {},
): Chunk[] {
  const size = opts.size ?? 1200;
  const overlap = opts.overlap ?? 200;
  const out: Chunk[] = [];
  pages.forEach((raw, i) => {
    const text = normalize(raw);
    let start = 0;
    while (start < text.length) {
      const hardEnd = Math.min(start + size, text.length);
      const cut =
        hardEnd === text.length ? hardEnd : findCut(text, start, hardEnd, size);
      const chunk = text.slice(start, cut).trimEnd();
      out.push({ page: i + 1, index: out.length, text: chunk });
      const end = start + chunk.length;
      if (cut >= text.length) break;
      // Next chunk starts `overlap` chars back, moved forward to a word start.
      let next = Math.max(end - overlap, start + 1);
      const space = text.slice(next, next + 40).search(/\s\S/);
      if (space >= 0 && next > 0 && /\S/.test(text[next - 1]))
        next += space + 1;
      while (next < text.length && /\s/.test(text[next])) next++;
      start = next;
    }
  });
  return out;
}
