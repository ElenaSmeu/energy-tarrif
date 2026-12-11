import request from 'supertest';

process.env.INGEST_ON_START = 'false';
process.env.JWT_SECRET ??= 'e2e-test-secret';

const { default: handler, getApp } = await import('../src/serverless.js');

describe('serverless handler (e2e)', () => {
  afterAll(async () => {
    await (await getApp()).close();
  });

  it('creates one Nest app for concurrent cold requests', async () => {
    const [a, b] = await Promise.all([getApp(), getApp()]);
    expect(a).toBe(b);
  });

  it('serves the API through the request handler', async () => {
    await request(handler).get('/api/health').expect(200);
  });

  it('returns the API JSON 404 for unknown /api paths', async () => {
    const res = await request(handler).get('/api/nope').expect(404);
    expect(res.headers['content-type']).toMatch(/json/);
  });
});
