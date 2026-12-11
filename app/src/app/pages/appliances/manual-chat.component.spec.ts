import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../core/api.service';
import type { ChatStreamEvent } from '../../core/chat-stream';
import { CHAT_STREAM, ManualChatComponent } from './manual-chat.component';

const appliance = {
  id: 'a1',
  name: 'Dishwasher',
  durationMin: 220,
  powerKw: 0.23,
  earliestStart: '00:00',
  latestEnd: '23:59',
  selectedProgramId: 'eco',
  cyclesPerWeek: 3,
  hasManual: true,
};

function stream(events: ChatStreamEvent[]) {
  return vi.fn(async function* () {
    for (const e of events) yield e;
  });
}

async function settle(f: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    f.detectChanges();
  }
  await f.whenStable();
}

describe('ManualChatComponent', () => {
  const api = { manualLink: vi.fn() };
  let chat: ReturnType<typeof stream>;

  function create(events: ChatStreamEvent[] | Error) {
    chat =
      events instanceof Error
        ? vi.fn(async function* () {
            yield* [];
            throw events;
          })
        : stream(events);
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: api },
        { provide: CHAT_STREAM, useValue: chat },
        { provide: MAT_DIALOG_DATA, useValue: { appliance, documentId: 'd1' } },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
      ],
    });
    const f = TestBed.createComponent(ManualChatComponent);
    f.detectChanges();
    return f;
  }

  beforeEach(() => {
    api.manualLink.mockReset();
    TestBed.resetTestingModule();
  });

  it('appends the user message and the streamed assistant reply', async () => {
    const f = create([
      { type: 'text', text: 'Eco uses ' },
      { type: 'text', text: '0.85 kWh [p. 3].' },
      { type: 'done', usage: {} },
    ]);
    await f.componentInstance.send('How much does Eco use?');
    await settle(f);
    const msgs = [...f.nativeElement.querySelectorAll('[data-test="msg"]')].map((e: Element) =>
      e.textContent?.trim(),
    );
    expect(msgs[0]).toContain('How much does Eco use?');
    expect(msgs[1]).toContain('Eco uses 0.85 kWh');
    expect(chat).toHaveBeenCalledWith('a1', [{ role: 'user', content: 'How much does Eco use?' }]);
  });

  it('sends the whole history on the next turn', async () => {
    const f = create([
      { type: 'text', text: 'Answer' },
      { type: 'done', usage: {} },
    ]);
    await f.componentInstance.send('Q1');
    await f.componentInstance.send('Q2');
    expect(chat.mock.calls[1]).toEqual([
      'a1',
      [
        { role: 'user', content: 'Q1' },
        { role: 'assistant', content: 'Answer' },
        { role: 'user', content: 'Q2' },
      ],
    ]);
  });

  it('renders [p. N] as a link that opens the manual at that page', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    api.manualLink.mockReturnValue(of({ url: 'https://files/m.pdf?token=x' }));
    const f = create([
      { type: 'text', text: 'See [p. 3].' },
      { type: 'done', usage: {} },
    ]);
    await f.componentInstance.send('Where?');
    await settle(f);
    const link = f.nativeElement.querySelector('[data-test="cite"]') as HTMLAnchorElement;
    expect(link.textContent?.trim()).toBe('p. 3');
    link.click();
    expect(api.manualLink).toHaveBeenCalledWith('d1');
    expect(open).toHaveBeenCalledWith('https://files/m.pdf?token=x#page=3', '_blank', 'noopener');
  });

  it('shows API errors inline', async () => {
    const f = create(new Error('Chat limit reached, try again later'));
    await f.componentInstance.send('Hi');
    await settle(f);
    expect(f.nativeElement.querySelector('[data-test="chat-error"]').textContent).toContain(
      'Chat limit reached, try again later',
    );
  });

  it('shows error events from the stream inline', async () => {
    const f = create([
      { type: 'text', text: 'Partial' },
      { type: 'error', message: 'The assistant is unavailable' },
    ]);
    await f.componentInstance.send('Hi');
    await settle(f);
    expect(f.nativeElement.querySelector('[data-test="chat-error"]').textContent).toContain(
      'The assistant is unavailable',
    );
  });
});
