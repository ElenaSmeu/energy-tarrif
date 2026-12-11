import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import {
  assertJwtSecretSafe,
  warnIfDefaultJwtSecret,
} from './common/jwt-secret-warning.js';

async function bootstrap() {
  assertJwtSecretSafe(process.env.JWT_SECRET, process.env.NODE_ENV);
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  warnIfDefaultJwtSecret(process.env.JWT_SECRET, new Logger('Bootstrap'));
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
