import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createPg, databaseUrl, migrateDeploy } from '../test/embedded-pg.js';

const DB = 'energy';
const dir = join(import.meta.dirname, '..', '.pgdata');
const fresh = !existsSync(join(dir, 'PG_VERSION'));

const pg = createPg(dir, true);
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase(DB);

const url = databaseUrl(DB);
migrateDeploy(url);
execSync('npx prisma db seed', {
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url },
});
console.log(`Dev database ready: ${url} (Ctrl+C to stop)`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
