import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { getAiConfiguration } from './ai/get-ai-configuration.js';
import type { Environment } from './config.js';
import { N8nDeliveryConfiguration } from './automation/automation-policy.js';

export async function createApp(environment: Environment) {
  if (!environment.DATABASE_URL && environment.NODE_ENV !== 'test') {
    throw new Error('Database URL is required to start the application');
  }

  if (environment.DATABASE_URL && !environment.SUPABASE_URL) {
    throw new Error('Supabase URL is required to start the application');
  }

  let deliveryConfiguration: Readonly<N8nDeliveryConfiguration> | undefined;

  if (
    environment.N8N_WEBHOOK_URL !== undefined &&
    environment.N8N_WEBHOOK_SECRET !== undefined
  ) {
    deliveryConfiguration = {
      webhookUrl: environment.N8N_WEBHOOK_URL,
      webhookSecret: environment.N8N_WEBHOOK_SECRET,
    };
  }

  const rootModule =
    environment.DATABASE_URL && environment.SUPABASE_URL
      ? AppModule.register(
          environment.DATABASE_URL,
          environment.SUPABASE_URL,
          environment.RETURN_WINDOW_DAYS,
          environment.SUPABASE_STORAGE_SECRET_KEY,
          environment.SUPABASE_STORAGE_BUCKET,
          environment.ASSESSMENT_SLA_HOURS,
          environment.AUTOMATION_CALLBACK_SECRET,
          deliveryConfiguration,
          getAiConfiguration(environment),
        )
      : AppModule;
  const app = await NestFactory.create(rootModule, {
    logger: environment.NODE_ENV === 'test' ? false : ['log', 'warn', 'error'],
  });
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: environment.WEB_ORIGIN,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  app.enableShutdownHooks();
  return app;
}
