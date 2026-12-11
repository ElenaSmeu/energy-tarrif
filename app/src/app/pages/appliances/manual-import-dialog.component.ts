import { HttpErrorResponse } from '@angular/common/http';
import { Component, InjectionToken, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { upload } from '@vercel/blob/client';
import type { ManualImportResultDto } from '@energy/shared-types';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';

export const MAX_PDF_BYTES = 20 * 1024 * 1024;

export interface ManualImportDialogData {
  uploadMode: 'blob' | 'local';
  /** Attach to this appliance instead of creating a new one. */
  applianceId?: string;
}

type BlobUpload = (
  pathname: string,
  file: File,
  options: {
    access: 'private';
    handleUploadUrl: string;
    contentType: string;
    onUploadProgress: (e: { percentage: number }) => void;
  },
) => Promise<{ url: string }>;

/** Browser → Vercel Blob client upload (authenticated token request). Overridden in tests. */
export const BLOB_UPLOAD = new InjectionToken<BlobUpload>('BLOB_UPLOAD', {
  providedIn: 'root',
  factory: () => {
    const auth = inject(AuthService);
    return (pathname, file, options) =>
      upload(pathname, file, {
        ...options,
        headers: { Authorization: `Bearer ${auth.token() ?? ''}` },
      });
  },
});

type Phase = 'choose' | 'uploading' | 'reading' | 'error';

function apiMessage(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    const m = (e.error as { message?: string | string[] } | null)?.message;
    const text = Array.isArray(m) ? m.join(', ') : m;
    if (text && e.status < 500) return text;
    if (e.status === 413) return 'PDF is larger than 20 MB';
  }
  return 'Could not import the manual. Please try again.';
}

@Component({
  selector: 'app-manual-import-dialog',
  imports: [MatButtonModule, MatDialogModule, MatProgressBarModule],
  template: `
    <h2 mat-dialog-title>Import from manual</h2>
    <mat-dialog-content>
      <p>
        Upload the appliance's manual or spec sheet (PDF with text, up to 20 MB). We read the
        programs' energy use and duration, with the page each value comes from.
      </p>
      @switch (phase()) {
        @case ('uploading') {
          <p>Uploading… {{ progress() }}%</p>
          <mat-progress-bar mode="determinate" [value]="progress()" />
        }
        @case ('reading') {
          <p data-test="reading">Reading the manual…</p>
          <mat-progress-bar mode="indeterminate" />
        }
        @default {
          <input
            type="file"
            accept="application/pdf,.pdf"
            (change)="onFile($event)"
            data-test="file"
          />
        }
      }
      @if (error()) {
        <p class="error" data-test="import-error">{{ error() }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" (click)="ref.close()" [disabled]="busy()">Cancel</button>
    </mat-dialog-actions>
  `,
  styles: `
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class ManualImportDialogComponent {
  private readonly api = inject(ApiService);
  private readonly blobUpload = inject(BLOB_UPLOAD);
  private readonly data = inject<ManualImportDialogData>(MAT_DIALOG_DATA);
  readonly ref =
    inject<MatDialogRef<ManualImportDialogComponent, ManualImportResultDto>>(MatDialogRef);

  readonly phase = signal<Phase>('choose');
  readonly progress = signal(0);
  readonly error = signal<string | null>(null);
  readonly busy = () => this.phase() === 'uploading' || this.phase() === 'reading';

  onFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (file) void this.start(file);
  }

  async start(file: File): Promise<void> {
    this.error.set(null);
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      this.fail('Only PDF files are supported');
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      this.fail('PDF is larger than 20 MB');
      return;
    }
    try {
      this.phase.set('uploading');
      this.progress.set(0);
      const fileKey =
        this.data.uploadMode === 'blob'
          ? (
              await this.blobUpload(file.name, file, {
                access: 'private',
                handleUploadUrl: '/api/manuals/upload-token',
                contentType: 'application/pdf',
                onUploadProgress: (e) => this.progress.set(Math.round(e.percentage)),
              })
            ).url
          : (await firstValueFrom(this.api.localUpload(file))).fileKey;
      this.progress.set(100);
      this.phase.set('reading');
      const result = await firstValueFrom(
        this.api.importManual({ fileKey, filename: file.name }, this.data.applianceId),
      );
      this.ref.close(result);
    } catch (e) {
      this.fail(apiMessage(e));
    }
  }

  private fail(message: string): void {
    this.error.set(message);
    this.phase.set('error');
  }
}
