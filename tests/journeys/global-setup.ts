import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
export default async function setup() {
  execFileSync(
    process.execPath,
    [resolve('apps/api/dist/test/journeys/setup.js')],
    {
      cwd: resolve('apps/api'),
      stdio: 'inherit',
    },
  );
}
