import {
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
