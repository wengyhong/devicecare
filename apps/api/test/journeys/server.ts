import { resolve } from 'node:path';
import { createApp } from '../../src/app.js';
import { readEnvironment } from '../../src/config.js';
import {
  journeyWebOrigin,
  loadJourneyConfiguration,
  loadJourneyDatabaseUrl,
} from './journey-configuration.js';

async function main() {
  const root = resolve('../..'); // npm workspace commands run from apps/api.
  const configuration = loadJourneyConfiguration(root);
  const environment = readEnvironment({
    NODE_ENV: 'test',
    HOST: '127.0.0.1',
    PORT: '4002',
    WEB_ORIGIN: journeyWebOrigin,
    DATABASE_URL: loadJourneyDatabaseUrl(root),
    SUPABASE_URL: configuration.supabaseUrl,
    AI_MODE: 'mock',
  });
  const app = await createApp(environment);
  await app.listen(environment.PORT, environment.HOST);
}
main().catch(() => {
  console.error(
    'Journey API startup failed. Check test configuration, database availability and port 4002.',
  );
  process.exitCode = 1;
});
