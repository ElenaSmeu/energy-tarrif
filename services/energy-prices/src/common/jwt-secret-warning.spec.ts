import {
  assertJwtSecretSafe,
  DEFAULT_JWT_SECRET,
  warnIfDefaultJwtSecret,
} from './jwt-secret-warning.js';

describe('warnIfDefaultJwtSecret', () => {
  it('warns for the default secret', () => {
    const logger = { warn: vi.fn() };
    warnIfDefaultJwtSecret(DEFAULT_JWT_SECRET, logger);
    expect(logger.warn).toHaveBeenCalledOnce();
  });

  it('does not warn for other or missing secrets', () => {
    const logger = { warn: vi.fn() };
    warnIfDefaultJwtSecret('a-strong-secret', logger);
    warnIfDefaultJwtSecret(undefined, logger);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe('assertJwtSecretSafe', () => {
  it('throws in production with the default secret', () => {
    expect(() => assertJwtSecretSafe(DEFAULT_JWT_SECRET, 'production')).toThrow(
      /JWT_SECRET/,
    );
  });
  it('throws in production with a short secret', () => {
    expect(() => assertJwtSecretSafe('x'.repeat(31), 'production')).toThrow(
      /32/,
    );
  });
  it('throws in production when unset', () => {
    expect(() => assertJwtSecretSafe(undefined, 'production')).toThrow();
  });
  it('accepts a 32+ char secret in production', () => {
    expect(() =>
      assertJwtSecretSafe('x'.repeat(32), 'production'),
    ).not.toThrow();
  });
  it('never throws outside production', () => {
    expect(() =>
      assertJwtSecretSafe(DEFAULT_JWT_SECRET, 'development'),
    ).not.toThrow();
    expect(() => assertJwtSecretSafe(undefined, undefined)).not.toThrow();
  });
});
