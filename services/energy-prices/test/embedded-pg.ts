import { execSync } from 'node:child_process';
import EmbeddedPostgres from 'embedded-postgres';

export const PG_PORT = 54329;
export const PG_USER = 'postgres';
export const PG_PASSWORD = 'postgres';

export function databaseUrl(db: string): string {
  return `postgresql://${PG_USER}:${PG_PASSWORD}@localhost:${PG_PORT}/${db}`;
}

export function createPg(databaseDir: string, persistent: boolean) {
  return new EmbeddedPostgres({
    databaseDir,
    user: PG_USER,
    password: PG_PASSWORD,
    port: PG_PORT,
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
