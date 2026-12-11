import { describe, expect, it, vi } from 'vitest';
import { streamChat, type ChatStreamEvent } from './chat-stream';

function body(chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}

async function collect(it: AsyncIterable<ChatStreamEvent>): Promise<ChatStreamEvent[]> {
  const out: ChatStreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

describe('streamChat', () => {
  it('parses events split across network chunks', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(
          body([
            'data: {"type":"te',
            'xt","text":"Hi"}\n\n',
            'data: {"type":"done","usage":{}}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
      );
    const events = await collect(
      streamChat('a1', [{ role: 'user', content: 'hello' }], 'tok', fetchFn),
    );
    expect(events).toEqual([
      { type: 'text', text: 'Hi' },
      { type: 'done', usage: {} },
    ]);
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/appliances/a1/chat');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer tok');
    expect(JSON.parse(init.body as string)).toEqual({
      messages: [{ role: 'user', content: 'hello' }],
    });
  });

  it('handles CRLF separators and a trailing event without a blank line', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(
          body(['data: {"type":"text","text":"a"}\r\n\r\ndata: {"type":"text","text":"b"}']),
          { status: 200 },
        ),
      );
    const events = await collect(streamChat('a1', [], 'tok', fetchFn));
    expect(events).toEqual([
      { type: 'text', text: 'a' },
      { type: 'text', text: 'b' },
    ]);
  });

  it('throws the API message on non-2xx', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ message: 'Chat limit reached, try again later' }), {
          status: 429,
        }),
      );
    await expect(collect(streamChat('a1', [], 'tok', fetchFn))).rejects.toThrow(
      'Chat limit reached, try again later',
    );
  });

  it('throws a generic message when the error body is not JSON', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('Bad gateway', { status: 502 }));
    await expect(collect(streamChat('a1', [], 'tok', fetchFn))).rejects.toThrow(
      'The chat is unavailable right now.',
    );
  });
});
