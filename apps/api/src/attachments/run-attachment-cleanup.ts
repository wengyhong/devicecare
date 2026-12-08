import { NestFactory } from '@nestjs/core';
import type { Environment } from '../config.js';
import { requireCleanupConfiguration } from './cleanup-configuration.js';
import { AppModule } from '../app.module.js';
import { AttachmentService } from './attachment.service.js';

export async function runAttachmentCleanup(environment: Environment) {
  const config = requireCleanupConfiguration(environment);

  const app = await NestFactory.createApplicationContext(
    AppModule.register(
      config.databaseUrl,
      config.supabaseUrl,
      config.returnWindowDays,
      config.storageSecretKey,
      config.storageBucket,
    ),
    {
      logger: ['warn', 'error'],
      abortOnError: false,
    },
  );

  try {
    return await app.get(AttachmentService).runCleanupBatch();
  } finally {
    await app.close();
  }
}
