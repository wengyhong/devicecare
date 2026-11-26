import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import type { Environment } from './config.js';

export async function createApp(environment: Environment) {
  const app = await NestFactory.create(AppModule, {
    logger: environment.NODE_ENV === 'test' ? false : ['log', 'warn', 'error'],
  });
  app.setGlobalPrefix('api');
  app.enableCors({ origin: environment.WEB_ORIGIN, methods: ['GET'] });
  app.enableShutdownHooks();
  return app;
}
