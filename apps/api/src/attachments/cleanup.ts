import { readEnvironment } from '../config.js';
import { runAttachmentCleanup } from './run-attachment-cleanup.js';

async function main(): Promise<void> {
  const environment = readEnvironment();
  const result = await runAttachmentCleanup(environment);

  console.log(JSON.stringify(result));

  if (result.failed > 0) {
    process.exitCode = 1;
  }
}

main().catch(() => {
  console.error(
    'Attachment cleanup failed. Check development configuration and service availability.',
  );
  process.exitCode = 1;
});
