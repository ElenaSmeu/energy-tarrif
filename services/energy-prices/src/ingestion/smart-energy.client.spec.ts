import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SmartEnergyClient } from './smart-energy.client.js';
import { SmartEnergyFormatError } from './smart-energy.parser.js';

const fixture = readFileSync(
  join(import.meta.dirname, '../../test/fixtures/price-2026-12-02.json'),
  'utf8',
);

function makeClient(url?: string) {
  const config = { get: vi.fn().mockReturnValue(url) };
  return new SmartEnergyClient(config as unknown as ConfigService);
}

describe('SmartEnergyClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the default URL when SMARTENERGY_URL is unset', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(fixture));
    vi.stubGlobal('fetch', fetchMock);
    await makeClient(undefined).fetchPrices();
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://apis.smartenergy.at/market/v1/price',
    );
  });

  it('uses the configured URL', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(fixture));
    vi.stubGlobal('fetch', fetchMock);
    await makeClient('http://x.test/p').fetchPrices();
    expect(fetchMock.mock.calls[0][0]).toBe('http://x.test/p');
  });

  it('rejects non-2xx', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('no', { status: 503 })),
    );
    await expect(makeClient().fetchPrices()).rejects.toThrow(
      SmartEnergyFormatError,
    );
  });

  it('rejects invalid JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>')));
    await expect(makeClient().fetchPrices()).rejects.toThrow(
      SmartEnergyFormatError,
    );
  });

  it('wraps network failures', async () => {
    const cause = new TypeError('fetch failed');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(cause));
    const p = makeClient().fetchPrices();
    await expect(p).rejects.toThrow(SmartEnergyFormatError);
    await expect(p).rejects.toThrow(
      /Request to smartENERGY failed: fetch failed/,
    );
    await expect(p).rejects.toMatchObject({ cause });
  });

  it('wraps timeouts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new DOMException('timed out', 'TimeoutError')),
    );
    await expect(makeClient().fetchPrices()).rejects.toThrow(
      SmartEnergyFormatError,
    );
  });

  it('parses a valid body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(fixture)));
    const r = await makeClient().fetchPrices();
    expect(r.points).toHaveLength(96);
  });
});
