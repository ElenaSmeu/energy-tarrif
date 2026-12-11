import type { ChatCitationDto, ChatMessageDto } from '@energy/shared-types';

/** Mirrors the server's ChatEvent (one per SSE `data:` line). */
export type ChatStreamEvent =
  | { type: 'text'; text: string }
  | { type: 'citation'; citation: ChatCitationDto }
  | { type: 'done'; usage: unknown }
  | { type: 'error'; message: string };

const UNAVAILABLE = 'The chat is unavailable right now.';

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: string | string[] };
    const m = Array.isArray(body.message) ? body.message.join(', ') : body.message;
    return m || UNAVAILABLE;
  } catch {
    return UNAVAILABLE;
  }
}

function parseEvent(block: string): ChatStreamEvent | null {
  const data = block
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice(5).replace(/^ /, ''))
    .join('\n');
  return data ? (JSON.parse(data) as ChatStreamEvent) : null;
}

/**
 * POSTs the conversation and yields server-sent events as they arrive.
 * Uses fetch rather than EventSource, which can neither POST nor send an Authorization header.
 */
export async function* streamChat(
  applianceId: string,
  messages: ChatMessageDto[],
  token: string,
  fetchFn: typeof fetch = fetch,
): AsyncGenerator<ChatStreamEvent> {
  const res = await fetchFn(`/api/appliances/${applianceId}/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ messages }),
  });
  if (!res.ok || !res.body) throw new Error(res.ok ? UNAVAILABLE : await errorMessage(res));

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer = (buffer + value).replace(/\r\n?/g, '\n');
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) >= 0) {
        const event = parseEvent(buffer.slice(0, sep));
        buffer = buffer.slice(sep + 2);
        if (event) yield event;
      }
    }
    const last = parseEvent(buffer.trim());
    if (last) yield last;
  } finally {
    reader.releaseLock();
  }
}
