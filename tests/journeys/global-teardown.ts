import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
export default async function teardown() {
  execFileSync(
    process.execPath,
    [resolve('apps/api/dist/test/journeys/cleanup.js')],
    {
      cwd: resolve('apps/api'),
      stdio: 'inherit',
    },
  );
}
