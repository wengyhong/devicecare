import { createApp } from './app.js';
import { readEnvironment } from './config.js';

async function bootstrap() {
  const environment = readEnvironment();
  const app = await createApp(environment);
  await app.listen(environment.PORT, environment.HOST);
}

bootstrap().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Application startup failed',
  );
  process.exitCode = 1;
});
