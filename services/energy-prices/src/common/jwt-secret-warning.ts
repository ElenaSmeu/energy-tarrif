export const DEFAULT_JWT_SECRET = 'change-me-in-production';

/** Warns (never throws) when the well-known default JWT secret is in use. */
export function warnIfDefaultJwtSecret(
  secret: string | undefined,
  logger: { warn: (message: string) => void },
): void {
  if (secret === DEFAULT_JWT_SECRET) {
    logger.warn(
      'JWT_SECRET is the insecure default "change-me-in-production". Set a strong JWT_SECRET (and change DB credentials) for any real deployment.',
    );
  }
}

/**
 * Refuses to start in production with a missing, default or short (< 32 chars)
 * JWT secret. No-op outside production.
 */
export function assertJwtSecretSafe(
  secret: string | undefined,
  nodeEnv: string | undefined,
): void {
  if (nodeEnv !== 'production') return;
  if (!secret) throw new Error('JWT_SECRET must be set in production');
  if (secret === DEFAULT_JWT_SECRET) {
    throw new Error('JWT_SECRET must not be the default in production');
  }
  if (secret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters in production');
  }
}
