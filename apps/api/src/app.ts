import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import type { Environment } from './config.js';

export async function createApp(environment: Environment) {
  if (!environment.DATABASE_URL && environment.NODE_ENV !== 'test') {
    throw new Error('Database URL is required to start the application');
  }

  if (environment.DATABASE_URL && !environment.SUPABASE_URL) {
    throw new Error('Supabase URL is required to start the application');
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
        )
      : AppModule;
  const app = await NestFactory.create(rootModule, {
    logger: environment.NODE_ENV === 'test' ? false : ['log', 'warn', 'error'],
  });
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: environment.WEB_ORIGIN,
    methods: ['GET', 'POST', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  app.enableShutdownHooks();
  return app;
}
