import { execSync } from 'node:child_process';
import EmbeddedPostgres from 'embedded-postgres';

export const PG_PORT = 54329;
/** e2e uses its own port so a running dev DB does not block the suite. */
export const E2E_PG_PORT = Number(process.env.E2E_PG_PORT ?? 54339);
export const PG_USER = 'postgres';
export const PG_PASSWORD = 'postgres';

export function databaseUrl(db: string, port = PG_PORT): string {
  return `postgresql://${PG_USER}:${PG_PASSWORD}@localhost:${port}/${db}`;
}

export function createPg(
  databaseDir: string,
  persistent: boolean,
  port = PG_PORT,
) {
  return new EmbeddedPostgres({
    databaseDir,
    user: PG_USER,
    password: PG_PASSWORD,
    port,
    persistent,
    onLog: () => {},
    onError: () => {},
  });
}

export function migrateDeploy(url: string): void {
  execSync('npx prisma migrate deploy', {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: url },
  });
}
