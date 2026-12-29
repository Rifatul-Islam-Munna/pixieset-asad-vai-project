import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { json, raw, static as serveStatic, urlencoded, type Request, type Response, type NextFunction } from 'express';
import { performance } from 'node:perf_hooks';
import { join } from 'path';
import { cwd } from 'process';
import compression from 'compression';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { runtimeRole, startRuntimeDiagnostics } from './lib/runtime-role';
import { assertBackendAvailable, BackendUnavailableError, BACKEND_UNAVAILABLE_EXIT_CODE, installBackendAvailabilityGate } from './backend-availability-gate';

function allowedOrigin(origin?: string) {
  if (!origin) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') return true;
    if (host === 'gallerista.app' || host.endsWith('.gallerista.app')) return true;
    const configured = [process.env.FRONTEND_URL, process.env.ROOT_DOMAIN]
      .filter(Boolean)
      .map((value) => new URL(String(value).includes('://') ? String(value) : `https://${value}`).hostname.toLowerCase());
    return configured.some((item) => host === item || host.endsWith(`.${item}`));
  } catch {
    return false;
  }
}

async function bootstrap() {
  await assertBackendAvailable();
  // Keep application imports and their side effects behind the startup check.
  const { AppModule } = require('./app.module') as typeof import('./app.module');
  if (runtimeRole() === "worker") {
    const worker = await NestFactory.createApplicationContext(AppModule);
    worker.enableShutdownHooks();
    startRuntimeDiagnostics();
    console.info("[runtime] dedicated background worker started (no HTTP listener)");
    return;
  }
  const app = await NestFactory.create(AppModule);
  app.getHttpAdapter().getInstance().set('trust proxy', true);
  // Route patterns only: never log URLs with IDs, query strings, headers or customer data.
  const slowMs = Math.max(100, Number(process.env.SLOW_API_LOG_MS) || 750);
  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = performance.now();
    res.once("finish", () => {
      const elapsed = performance.now() - start;
      if (elapsed >= slowMs) {
        const route = typeof req.route?.path === "string" ? req.route.path : "unmatched";
        console.warn("[slow-api] method=" + req.method + " route=" + route + " status=" + res.statusCode + " ms=" + Math.round(elapsed));
      }
    });
    next();
  });
  app.use(compression());
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
  app.use(cookieParser());
  app.enableCors({
    origin: (origin, callback) => callback(null, allowedOrigin(origin) ? origin || true : false),
    credentials: true,
  });
  app.use(
    '/uploads',
    serveStatic(join(cwd(), 'uploads'), {
      setHeaders: (response) => {
        response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      },
    }),
  );
  app.use('/billing/stripe/webhook', raw({ type: 'application/json' }));
  app.use('/billing/paypal/webhook', raw({ type: 'application/json' }));
  app.use('/public/collections/store/paypal/webhook', raw({ type: 'application/json' }));
  app.use(json({ limit: '20mb' }));
  app.use(urlencoded({ extended: true, limit: '20mb' }));
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true }));
  await app.init();
  await installBackendAvailabilityGate(app.getHttpServer(), allowedOrigin);
  await app.listen(process.env.PORT ?? 4000);
  startRuntimeDiagnostics();
}
bootstrap().catch((error: unknown) => {
  console.error('[bootstrap] Backend startup failed.', error);
  process.exit(error instanceof BackendUnavailableError ? BACKEND_UNAVAILABLE_EXIT_CODE : 1);
});
