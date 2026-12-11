import { chunkPages } from './chunker.js';

/** Length of the longest suffix of `prev` that is a prefix of `next`. */
const sharedLen = (prev: string, next: string) => {
  for (let k = Math.min(prev.length, next.length); k > 0; k--) {
    if (prev.endsWith(next.slice(0, k))) return k;
  }
  return 0;
};

describe('chunkPages', () => {
  const chunks = chunkPages(['a'.repeat(3000), '', 'short']);
  const page1 = chunks.filter((c) => c.page === 1);

  it('keeps chunks within the size limit', () => {
    expect(page1.length).toBeGreaterThan(1);
    for (const c of page1) expect(c.text.length).toBeLessThanOrEqual(1200);
  });

  it('overlaps adjacent chunks of one page by at least 150 chars', () => {
    for (let i = 1; i < page1.length; i++) {
      expect(
        sharedLen(page1[i - 1].text, page1[i].text),
      ).toBeGreaterThanOrEqual(150);
    }
  });

  it('overlaps on word boundaries in real text', () => {
    const words = Array.from({ length: 600 }, (_, i) => `wort${i}`).join(' ');
    const cs = chunkPages([words]);
    expect(cs.length).toBeGreaterThan(1);
    for (let i = 1; i < cs.length; i++) {
      expect(sharedLen(cs[i - 1].text, cs[i].text)).toBeGreaterThanOrEqual(150);
      expect(cs[i].text).toMatch(/^wort\d+ /);
    }
  });

  it('yields nothing for empty pages and never crosses pages', () => {
    expect(chunks.some((c) => c.page === 2)).toBe(false);
    expect(chunks.at(-1)).toMatchObject({ page: 3, text: 'short' });
  });

  it('numbers chunks globally from 0', () => {
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
  });

  it('prefers paragraph and sentence boundaries', () => {
    const para = 'Erster Absatz. '.repeat(50).trim();
    const text = `${para}\n\n${'Zweiter Satz hier. '.repeat(60).trim()}`;
    const [first] = chunkPages([text]);
    expect(first.text).toBe(para);
  });

  it('normalizes whitespace', () => {
    expect(chunkPages(['  a \t b  \n\n\n c  '])[0].text).toBe('a b\n\nc');
  });
});
