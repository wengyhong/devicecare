import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { loadTestDatabaseUrl } from './helpers/test-database.js';

const require = createRequire(import.meta.url);

try {
  const databaseUrl = loadTestDatabaseUrl();

  const result = spawnSync(
    process.execPath,
    [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
    {
      env: {
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: databaseUrl,
      },
      stdio: 'inherit',
    },
  );

  if (result.error) {
    throw new Error('Could not start the Prisma CLI');
  }

  process.exitCode = result.status ?? 1;
} catch {
  console.error(
    'Test database preparation failed. Check .env.test and the isolated database.',
  );
  process.exitCode = 1;
}
