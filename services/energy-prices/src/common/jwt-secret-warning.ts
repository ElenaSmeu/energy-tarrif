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
