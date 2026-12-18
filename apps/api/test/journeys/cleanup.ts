import { resolve } from 'node:path';
import { cleanupJourneyRuntime } from './journey-runtime.js';

cleanupJourneyRuntime(resolve('../..'), process.ppid).catch(() => {
  console.error(
    'Journey cleanup failed. Stop other journey runs and check the isolated database; retain .journey-runtime for recovery.',
  );
  process.exitCode = 1;
});
