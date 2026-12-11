import type { ChatEvent } from './ports.js';

const MARKER = /\s*\[(?:p|S)\.\s?(\d{1,4})\]/g;
/** A possibly unfinished marker at the end of the buffer, e.g. " [p. 1". */
const DANGLING = /\s*\[(?:[pS](?:\.\s?\d{0,4})?)?$/;
const TRAILING_SPACE = /\s+$/;

export type PageLookup = (
  page: number,
) => { documentId: string; text: string } | undefined;

/**
 * Passes chat events through, checking every `[p. N]` page marker in the
 * streamed text against the pages the manual search actually returned this
 * turn. Verified markers stay and produce one `citation` event per page;
 * unverifiable ones are removed. Markers split across chunks are handled by
 * holding back a short tail until it is complete.
 */
export async function* verifyCitations(
  events: AsyncIterable<ChatEvent>,
  lookup: PageLookup,
): AsyncIterable<ChatEvent> {
  let buffer = '';
  const cited = new Set<number>();

  function* emit(text: string): Generator<ChatEvent> {
    const found: ChatEvent[] = [];
    const cleaned = text.replace(MARKER, (marker, page: string) => {
      const n = Number(page);
      const hit = lookup(n);
      if (!hit) return '';
      if (!cited.has(n)) {
        cited.add(n);
        found.push({
          type: 'citation',
          citation: { page: n, documentId: hit.documentId, text: hit.text },
        });
      }
      return marker;
    });
    if (cleaned) yield { type: 'text', text: cleaned };
    yield* found;
  }

  for await (const event of events) {
    if (event.type !== 'text') {
      yield* emit(buffer);
      buffer = '';
      yield event;
      continue;
    }
    buffer += event.text;
    const hold =
      DANGLING.exec(buffer)?.index ??
      TRAILING_SPACE.exec(buffer)?.index ??
      buffer.length;
    const ready = buffer.slice(0, hold);
    buffer = buffer.slice(hold);
    yield* emit(ready);
  }
  yield* emit(buffer);
}
