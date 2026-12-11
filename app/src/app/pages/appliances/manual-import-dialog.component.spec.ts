import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { ApiService } from '../../core/api.service';
import { BLOB_UPLOAD, ManualImportDialogComponent } from './manual-import-dialog.component';

describe('ManualImportDialogComponent', () => {
  const api = { localUpload: vi.fn(), importManual: vi.fn() };
  const blobUpload = vi.fn();
  const close = vi.fn();

  function create(uploadMode: 'local' | 'blob' = 'local') {
    TestBed.configureTestingModule({
      imports: [ManualImportDialogComponent],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: BLOB_UPLOAD, useValue: blobUpload },
        { provide: MAT_DIALOG_DATA, useValue: { uploadMode } },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const f = TestBed.createComponent(ManualImportDialogComponent);
    f.detectChanges();
    return f;
  }
  const pdf = (size: number, name = 'manual.pdf') => {
    const file = new File(['x'], name, { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: size });
    return file;
  };
  const text = (f: { nativeElement: HTMLElement }, sel: string) =>
    f.nativeElement.querySelector(sel)?.textContent?.trim();

  beforeEach(() =>
    [api.localUpload, api.importManual, blobUpload, close].forEach((m) => m.mockReset()),
  );

  it('rejects a 25 MB file without calling the API', async () => {
    const f = create();
    await f.componentInstance.start(pdf(25 * 1024 * 1024));
    f.detectChanges();
    expect(text(f, '[data-test="import-error"]')).toBe('PDF is larger than 20 MB');
    expect(api.localUpload).not.toHaveBeenCalled();
  });

  it('rejects non-PDF files', async () => {
    const f = create();
    await f.componentInstance.start(pdf(10, 'photo.jpg'));
    f.detectChanges();
    expect(text(f, '[data-test="import-error"]')).toBe('Only PDF files are supported');
  });

  it('uploads locally, imports and closes with the result', async () => {
    const result = { appliance: { id: 'a1' } };
    api.localUpload.mockReturnValue(of({ fileKey: 'local:k.pdf' }));
    api.importManual.mockReturnValue(of(result));
    const f = create();
    await f.componentInstance.start(pdf(1000));
    expect(api.importManual).toHaveBeenCalledWith(
      { fileKey: 'local:k.pdf', filename: 'manual.pdf' },
      undefined,
    );
    expect(close).toHaveBeenCalledWith(result);
  });

  it('uploads to Blob as a private file in blob mode', async () => {
    blobUpload.mockResolvedValue({ url: 'https://x.private.blob.vercel-storage.com/m.pdf' });
    api.importManual.mockReturnValue(of({}));
    const f = create('blob');
    await f.componentInstance.start(pdf(1000));
    expect(blobUpload.mock.calls[0][2]).toMatchObject({
      access: 'private',
      handleUploadUrl: '/api/manuals/upload-token',
    });
    expect(api.importManual).toHaveBeenCalledWith(
      { fileKey: 'https://x.private.blob.vercel-storage.com/m.pdf', filename: 'manual.pdf' },
      undefined,
    );
  });

  it('shows the API message when the import fails', async () => {
    api.localUpload.mockReturnValue(of({ fileKey: 'local:k.pdf' }));
    api.importManual.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 422,
            error: { message: 'This PDF has no text layer (scanned?)' },
          }),
      ),
    );
    const f = create();
    await f.componentInstance.start(pdf(1000));
    f.detectChanges();
    expect(text(f, '[data-test="import-error"]')).toBe('This PDF has no text layer (scanned?)');
    expect(close).not.toHaveBeenCalled();
  });
});
