import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPg, databaseUrl, migrateDeploy } from './embedded-pg.js';

const DB = 'energy_test';
let pg: ReturnType<typeof createPg> | undefined;
let dir: string | undefined;

/** Vitest globalSetup: throwaway embedded Postgres + migrations for e2e. */
export async function setup(): Promise<void> {
  dir = mkdtempSync(join(tmpdir(), 'energy-pg-'));
  pg = createPg(dir, false);
  await pg.initialise();
  await pg.start();
  await pg.createDatabase(DB);
  const url = databaseUrl(DB);
  process.env.DATABASE_URL = url;
  migrateDeploy(url);
}

export async function teardown(): Promise<void> {
  await pg?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
}
