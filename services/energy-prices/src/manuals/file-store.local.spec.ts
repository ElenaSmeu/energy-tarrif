import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalFileStore } from './file-store.local.js';
import { FileNotFoundError } from './ports.js';

describe('LocalFileStore', () => {
  let dir: string;
  let store: LocalFileStore;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'files-'));
    store = new LocalFileStore(dir, (key) => `signed(${key})`);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('round-trips bytes', async () => {
    const key = await store.save(new Uint8Array([1, 2, 3]), 'm.pdf');
    expect(key).toMatch(/^local:[0-9a-f-]{36}\.pdf$/);
    expect(Array.from(await store.read(key))).toEqual([1, 2, 3]);
  });

  it('owns only local keys', () => {
    expect(store.owns('local:x.pdf')).toBe(true);
    expect(store.owns('https://evil.example/x')).toBe(false);
  });

  it('rejects path traversal', async () => {
    await expect(store.read('local:../../etc/passwd')).rejects.toThrow();
  });

  it('throws FileNotFoundError after delete', async () => {
    const key = await store.save(new Uint8Array([1]), 'm.pdf');
    await store.delete(key);
    await expect(store.read(key)).rejects.toBeInstanceOf(FileNotFoundError);
  });

  it('builds a signed API URL', async () => {
    const key = await store.save(new Uint8Array([1]), 'm.pdf');
    const id = key.slice('local:'.length, -'.pdf'.length);
    expect(await store.publicUrl(key)).toBe(
      `/api/manuals/files/${id}?token=${encodeURIComponent(`signed(${key})`)}`,
    );
  });
});
