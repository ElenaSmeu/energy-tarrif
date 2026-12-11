import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type INestApplication, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import {
  assertJwtSecretSafe,
  warnIfDefaultJwtSecret,
} from './common/jwt-secret-warning.js';

type RequestListener = (req: IncomingMessage, res: ServerResponse) => void;

// One app per warm function instance; concurrent cold requests share this promise.
let appPromise: Promise<INestApplication> | undefined;

async function createApp(): Promise<INestApplication> {
  assertJwtSecretSafe(process.env.JWT_SECRET, process.env.NODE_ENV);
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  warnIfDefaultJwtSecret(process.env.JWT_SECRET, new Logger('Bootstrap'));
  await app.init();
  return app;
}

export function getApp(): Promise<INestApplication> {
  appPromise ??= createApp().catch((err: unknown) => {
    appPromise = undefined; // let the next request retry a failed cold start
    throw err;
  });
  return appPromise;
}

/** Vercel function entry: every /api/* request is delegated to Nest's Express instance. */
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const app = await getApp();
  const express = app.getHttpAdapter().getInstance() as RequestListener;
  express(req, res);
}
