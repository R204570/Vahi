import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app/app.module.js';
import { APP_CONFIG, type AppConfig } from './kernel/config/env.js';
import { ProblemFilter } from './kernel/http/problem.filter.js';
import { OutboxRelay } from './kernel/outbox/outbox-relay.service.js';
import { QUEUE_PORT, type QueuePort } from './kernel/ports/queue.port.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, { bufferLogs: false });

  const config = app.get<AppConfig>(APP_CONFIG);

  /**
   * SEC-3.2/3.3 — a strict CSP, nosniff, DENY framing, a tight referrer policy.
   * The API serves JSON, so `default-src 'none'` is the honest policy: nothing
   * here should ever load a script, a style or an image.
   */
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      // SEC-3.1 — HSTS with preload, but only where TLS actually terminates.
      hsts: config.isProduction
        ? { maxAge: 63_072_000, includeSubDomains: true, preload: true }
        : false,
    }),
  );

  app.use(cookieParser());

  // SEC-3.4 — an explicit allow-list. A wildcard origin with credentials is
  // both refused by browsers and a bad idea, so it is not offered.
  app.enableCors({
    origin: [config.webOrigin],
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-CSRF-Token', 'traceparent'],
    exposedHeaders: ['traceparent', 'RateLimit-Limit', 'RateLimit-Remaining', 'Retry-After'],
    maxAge: 600,
  });

  app.useGlobalFilters(new ProblemFilter(config.isProduction));

  /**
   * No global ValidationPipe. TR-5.2 makes Zod the single validation system —
   * the same schemas validate the request here and the form in the browser, and
   * OpenAPI is generated from them. Nest's pipe would pull in class-validator as
   * a second, competing definition of what a valid invoice is, and two sources
   * of truth about validation is how a field ends up required on one side only.
   */

  app.enableShutdownHooks();

  // Background work starts after the HTTP surface is wired, so a job that calls
  // back into the app finds it ready.
  const queue = app.get<QueuePort>(QUEUE_PORT);
  await queue.start();
  app.get(OutboxRelay);

  await app.listen(config.port, '0.0.0.0');

  logger.log(`Vahi API listening on http://localhost:${config.port}`);
  logger.log(`Environment: ${config.env} · drivers: queue=${config.drivers.queue}, ` +
    `cache=${config.drivers.cache}, storage=${config.drivers.storage}, keys=${config.drivers.keyProvider}`);
  if (config.disabledModules.size > 0) {
    logger.warn(`Disabled modules: ${[...config.disabledModules].join(', ')}`);
  }
}

bootstrap().catch((error) => {
  // A configuration or migration problem should stop the process loudly rather
  // than leave a half-started server accepting traffic it cannot serve.
  new Logger('Bootstrap').error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
