import { del, get, issueSignedToken, presignUrl } from '@vercel/blob';
import { FileNotFoundError, type FileStore } from './ports.js';

const LINK_TTL_MS = 10 * 60_000;

/**
 * PDFs in Vercel Blob, uploaded by the browser directly (client upload) as
 * private blobs. The API reads them with the store token and hands browsers a
 * short-lived presigned GET URL. fileKey = the blob URL.
 */
export class BlobFileStore implements FileStore {
  readonly mode = 'blob' as const;

  constructor(private readonly token: string) {}

  async read(fileKey: string): Promise<Uint8Array> {
    if (!this.owns(fileKey)) throw new FileNotFoundError(fileKey);
    const res = await get(fileKey, { access: 'private', token: this.token });
    if (!res || res.statusCode !== 200) throw new FileNotFoundError(fileKey);
    return new Uint8Array(await new Response(res.stream).arrayBuffer());
  }

  save(): Promise<string> {
    return Promise.reject(
      new Error('Blob mode: the browser uploads directly to Vercel Blob'),
    );
  }

  async delete(fileKey: string): Promise<void> {
    if (this.owns(fileKey)) await del(fileKey, { token: this.token });
  }

  async publicUrl(fileKey: string): Promise<string> {
    if (!this.owns(fileKey)) throw new FileNotFoundError(fileKey);
    const pathname = decodeURIComponent(new URL(fileKey).pathname.slice(1));
    const validUntil = Date.now() + LINK_TTL_MS;
    const signed = await issueSignedToken({
      token: this.token,
      pathname,
      operations: ['get'],
      validUntil,
    });
    const { presignedUrl } = await presignUrl(signed, {
      operation: 'get',
      pathname,
      access: 'private',
      validUntil,
    });
    return presignedUrl;
  }

  owns(fileKey: string): boolean {
    try {
      const url = new URL(fileKey);
      return (
        url.protocol === 'https:' &&
        url.hostname.endsWith('.blob.vercel-storage.com')
      );
    } catch {
      return false;
    }
  }
}
