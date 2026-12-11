import { schedulingEnabled } from './runtime.js';

describe('schedulingEnabled', () => {
  it('is on outside Vercel', () => {
    expect(schedulingEnabled({})).toBe(true);
  });
  it('is off on Vercel', () => {
    expect(schedulingEnabled({ VERCEL: '1' })).toBe(false);
  });
});
