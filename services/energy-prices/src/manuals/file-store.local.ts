import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FileNotFoundError, type FileStore } from './ports.js';

const KEY = /^local:([0-9a-f-]{36})\.pdf$/;

/** Files on local disk (dev, e2e, Docker), served through a signed API route. */
export class LocalFileStore implements FileStore {
  readonly mode = 'local' as const;

  constructor(
    private readonly dir: string,
    /** Signs a short-lived token for the file route (wired to JwtService). */
    private readonly sign: (fileKey: string) => string,
  ) {}

  private path(fileKey: string): { id: string; path: string } {
    const m = KEY.exec(fileKey);
    if (!m) throw new FileNotFoundError(fileKey);
    return { id: m[1], path: join(this.dir, `${m[1]}.pdf`) };
  }

  async read(fileKey: string): Promise<Uint8Array> {
    const { path } = this.path(fileKey);
    try {
      return new Uint8Array(await readFile(path));
    } catch {
      throw new FileNotFoundError(fileKey);
    }
  }

  async save(bytes: Uint8Array, _filename?: string): Promise<string> {
    await mkdir(this.dir, { recursive: true });
    const key = `local:${randomUUID()}.pdf`;
    await writeFile(this.path(key).path, bytes);
    return key;
  }

  async delete(fileKey: string): Promise<void> {
    await rm(this.path(fileKey).path, { force: true });
  }

  async publicUrl(fileKey: string): Promise<string> {
    const { id } = this.path(fileKey);
    return `/api/manuals/files/${id}?token=${encodeURIComponent(this.sign(fileKey))}`;
  }

  owns(fileKey: string): boolean {
    return fileKey.startsWith('local:');
  }
}
