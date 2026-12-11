import type { ChatEvent } from './ports.js';
import { verifyCitations } from './citations.js';

async function collect(events: ChatEvent[], pages: Record<number, string>) {
  async function* src() {
    for (const e of events) yield e;
  }
  const known = (page: number) =>
    pages[page] ? { documentId: 'd1', text: pages[page] } : undefined;
  const out: ChatEvent[] = [];
  for await (const e of verifyCitations(src(), known)) out.push(e);
  return out;
}
const text = (out: ChatEvent[]) =>
  out.flatMap((e) => (e.type === 'text' ? [e.text] : [])).join('');
const cited = (out: ChatEvent[]) =>
  out.flatMap((e) => (e.type === 'citation' ? [e.citation.page] : []));
const done: ChatEvent = {
  type: 'done',
  usage: { inputTokens: 1, outputTokens: 1 },
};

describe('verifyCitations', () => {
  it('keeps verified markers, emits a citation, strips unverifiable ones', async () => {
    const out = await collect(
      [
        { type: 'text', text: 'Eco uses 0.85 kWh [p. 3] and costs x [p. 99].' },
        done,
      ],
      { 3: 'Eco 50° 0,85' },
    );
    expect(text(out)).toBe('Eco uses 0.85 kWh [p. 3] and costs x.');
    expect(cited(out)).toEqual([3]);
    expect(out.at(-1)).toEqual(done);
  });

  it('handles markers split across chunks', async () => {
    const out = await collect(
      [
        { type: 'text', text: 'See [' },
        { type: 'text', text: 'p. ' },
        { type: 'text', text: '3] and [p' },
        { type: 'text', text: '. 7] ok' },
        done,
      ],
      { 3: 'x' },
    );
    expect(text(out)).toBe('See [p. 3] and ok');
    expect(cited(out)).toEqual([3]);
  });

  it('emits one citation per page', async () => {
    const out = await collect(
      [{ type: 'text', text: 'a [p. 3] b [p. 3]' }, done],
      { 3: 'x' },
    );
    expect(cited(out)).toEqual([3]);
  });

  it('flushes a dangling bracket that is not a marker', async () => {
    const out = await collect([{ type: 'text', text: 'array[0' }, done], {});
    expect(text(out)).toBe('array[0');
  });

  it('accepts [p.3] and [S. 3] spellings', async () => {
    const out = await collect(
      [{ type: 'text', text: 'a [p.3] b [S. 3]' }, done],
      { 3: 'x' },
    );
    expect(text(out)).toBe('a [p.3] b [S. 3]');
  });
});
