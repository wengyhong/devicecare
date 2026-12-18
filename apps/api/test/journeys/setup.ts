import { resolve } from 'node:path';
import { prepareJourneyRuntime } from './journey-runtime.js';

prepareJourneyRuntime(resolve('../..'), process.ppid).catch(() => {
  console.error(
    'Journey setup failed. Check dedicated account credentials, isolated database, and .journey-runtime recovery state.',
  );
  process.exitCode = 1;
});
