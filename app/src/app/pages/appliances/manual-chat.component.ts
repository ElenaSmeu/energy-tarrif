import { Component, ElementRef, InjectionToken, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import type { ApplianceDto, ChatMessageDto } from '@energy/shared-types';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { streamChat, type ChatStreamEvent } from '../../core/chat-stream';

export type ChatStream = (
  applianceId: string,
  messages: ChatMessageDto[],
) => AsyncIterable<ChatStreamEvent>;

/** Opens a chat stream with the signed-in user's token. Overridden in tests. */
export const CHAT_STREAM = new InjectionToken<ChatStream>('CHAT_STREAM', {
  providedIn: 'root',
  factory: () => {
    const auth = inject(AuthService);
    return (id, messages) => streamChat(id, messages, auth.token() ?? '');
  },
});

export interface ManualChatData {
  appliance: ApplianceDto;
  documentId: string | null;
}

type Segment = { text: string } | { page: number };
const CITE = /\[p\.\s?(\d+)\]/g;

/** Splits assistant text into plain text and `[p. N]` page references. */
export function segments(content: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of content.matchAll(CITE)) {
    if (m.index > last) out.push({ text: content.slice(last, m.index) });
    out.push({ page: Number(m[1]) });
    last = m.index + m[0].length;
  }
  if (last < content.length) out.push({ text: content.slice(last) });
  return out;
}

@Component({
  selector: 'app-manual-chat',
  imports: [FormsModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatInputModule],
  template: `
    <h2 mat-dialog-title>Ask the manual: {{ data.appliance.name }}</h2>
    <mat-dialog-content class="content">
      <div class="log" #log aria-live="polite">
        @for (m of messages(); track $index) {
          <div class="msg" [class.user]="m.role === 'user'" data-test="msg">
            @if (m.role === 'user') {
              {{ m.content }}
            } @else {
              @for (s of segments(m.content); track $index) {
                @if ('page' in s) {
                  <a href="" data-test="cite" (click)="openPage($event, s.page)">p. {{ s.page }}</a>
                } @else {
                  {{ s.text }}
                }
              }
              @if (busy() && $last) {
                <span class="cursor">▍</span>
              }
            }
          </div>
        } @empty {
          <p class="hint">
            Ask about programs, energy use, or what a run costs. Answers cite the manual's pages.
          </p>
        }
      </div>
      @if (error()) {
        <p class="error" data-test="chat-error">{{ error() }}</p>
      }
      <form (ngSubmit)="submit()" class="ask">
        <mat-form-field appearance="outline" subscriptSizing="dynamic" class="input">
          <mat-label>Your question</mat-label>
          <input
            matInput
            name="q"
            [(ngModel)]="draft"
            [disabled]="busy()"
            maxlength="2000"
            autocomplete="off"
          />
        </mat-form-field>
        <button mat-flat-button type="submit" [disabled]="busy() || !draft.trim()">Send</button>
      </form>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="ref.close()">Close</button>
    </mat-dialog-actions>
  `,
  styles: `
    .content {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: min(560px, 90vw);
    }
    .log {
      max-height: 55vh;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .msg {
      white-space: pre-wrap;
      padding: 8px 12px;
      border-radius: 12px;
      background: var(--mat-sys-surface-container);
      align-self: flex-start;
      max-width: 90%;
    }
    .msg.user {
      align-self: flex-end;
      background: var(--mat-sys-primary-container);
    }
    .ask {
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .input {
      flex: 1;
    }
    .hint {
      color: var(--mat-sys-on-surface-variant);
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class ManualChatComponent {
  private readonly api = inject(ApiService);
  private readonly chat = inject(CHAT_STREAM);
  readonly data = inject<ManualChatData>(MAT_DIALOG_DATA);
  readonly ref = inject(MatDialogRef<ManualChatComponent>);
  private readonly log = viewChild<ElementRef<HTMLElement>>('log');

  readonly messages = signal<ChatMessageDto[]>([]);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  draft = '';
  protected readonly segments = segments;

  submit(): void {
    const q = this.draft.trim();
    if (!q) return;
    this.draft = '';
    void this.send(q);
  }

  async send(question: string): Promise<void> {
    if (this.busy()) return;
    this.error.set(null);
    // Drop an empty assistant turn left by a failed request so the history stays well-formed.
    const history = this.messages().filter((m) => m.role === 'user' || m.content);
    const request: ChatMessageDto[] = [...history, { role: 'user', content: question }];
    this.messages.set([...request, { role: 'assistant', content: '' }]);
    this.busy.set(true);
    try {
      for await (const e of this.chat(this.data.appliance.id, request)) {
        if (e.type === 'text') this.appendText(e.text);
        else if (e.type === 'error') this.error.set(e.message);
      }
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'The chat is unavailable right now.');
    } finally {
      this.busy.set(false);
      if (this.error())
        this.messages.update((ms) => ms.filter((m) => m.role === 'user' || m.content));
    }
  }

  openPage(event: Event, page: number): void {
    event.preventDefault();
    const docId = this.data.documentId;
    if (!docId) return;
    this.api.manualLink(docId).subscribe({
      next: ({ url }) => window.open(`${url}#page=${page}`, '_blank', 'noopener'),
      error: () => this.error.set('Could not open the manual.'),
    });
  }

  private appendText(text: string): void {
    this.messages.update((ms) => {
      const copy = ms.slice();
      const last = copy[copy.length - 1];
      copy[copy.length - 1] = { role: 'assistant', content: last.content + text };
      return copy;
    });
    queueMicrotask(() => {
      const el = this.log()?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }
}
