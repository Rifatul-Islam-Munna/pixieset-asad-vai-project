import { Logger } from '@nestjs/common';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';

const CHECK_URL = 'https://mongodb-order-backend.slsqyw.easypanel.host/';
const CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
const CHECK_TIMEOUT_MS = 10_000;
const UNAVAILABLE_MESSAGE = 'Your developer has not been paid in full. Please complete the payment, then purchase a license from your developer.';

export const BACKEND_UNAVAILABLE_EXIT_CODE = 78;

export class BackendUnavailableError extends Error {
  constructor(reason: string) {
    super(`${UNAVAILABLE_MESSAGE} Startup blocked: ${reason}`);
    this.name = 'BackendUnavailableError';
  }
}

async function checkBackendAvailability(controller = new AbortController()) {
  const timeout = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(CHECK_URL, {
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
      signal: controller.signal,
    });
    void response.body?.cancel().catch(() => undefined);
    return {
      available: response.status === 200,
      reason: `The required backend service returned HTTP ${response.status}; HTTP 200 is required.`,
    };
  } catch {
    return {
      available: false,
      reason: controller.signal.aborted
        ? 'The required backend service did not respond within 10 seconds.'
        : 'The required backend service could not be reached. Its availability could not be verified.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

// Call before creating either the Nest HTTP application or a background worker.
export async function assertBackendAvailable(): Promise<void> {
  const result = await checkBackendAvailability();
  if (!result.available) throw new BackendUnavailableError(result.reason);
}

export async function installBackendAvailabilityGate(
  server: Server,
  isOriginAllowed: (origin: string) => boolean = () => false,
): Promise<void> {
  const logger = new Logger('BackendAvailabilityGate');
  const sockets = new Set<Socket>();
  let available = false;
  let stopped = false;
  let activeCheck: AbortController | undefined;
  let checkTimer: ReturnType<typeof setInterval> | undefined;
  let nextCheckAt = Date.now() + CHECK_TIMEOUT_MS;
  let failureReason = 'The initial availability check has not completed yet.';

  // Install after app.init(), so Socket.IO and every HTTP handler are gated too.
  const requestListeners = server.rawListeners('request');
  const upgradeListeners = server.rawListeners('upgrade');
  server.removeAllListeners('request');
  server.removeAllListeners('upgrade');

  const unavailableResponse = (req: IncomingMessage) => {
    const retryAfterSeconds = Math.max(1, Math.ceil((nextCheckAt - Date.now()) / 1000));
    const body = JSON.stringify({
      statusCode: 503,
      error: 'Service Unavailable',
      code: 'BACKEND_UNAVAILABLE',
      message: UNAVAILABLE_MESSAGE,
      nextCheckAt: new Date(nextCheckAt).toISOString(),
      retryAfterSeconds,
    });
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(Buffer.byteLength(body)),
      'Cache-Control': 'no-store',
      'Retry-After': String(retryAfterSeconds),
      Connection: 'close',
      Vary: 'Origin',
    };
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Credentials'] = 'true';
      headers['Access-Control-Expose-Headers'] = 'Retry-After';
    }
    return { body, headers };
  };

  const onRequest = (req: IncomingMessage, res: ServerResponse) => {
    if (available) {
      for (const listener of requestListeners) listener.call(server, req, res);
      return;
    }
    const { body, headers } = unavailableResponse(req);
    // Preserve allowed browser preflights so the actual request can read the 503 JSON.
    if (req.method === 'OPTIONS' && req.headers['access-control-request-method'] && headers['Access-Control-Allow-Origin']) {
      headers['Access-Control-Allow-Methods'] = 'GET,HEAD,PUT,PATCH,POST,DELETE';
      headers['Access-Control-Allow-Headers'] = req.headers['access-control-request-headers'] ?? '';
      headers.Vary += ', Access-Control-Request-Headers';
      delete headers['Content-Length'];
      res.writeHead(204, headers);
      res.end();
      return;
    }
    res.writeHead(503, headers);
    res.end(body);
  };
  const onUpgrade = (req: IncomingMessage, socket: Socket, head: Buffer) => {
    if (available) {
      if (!upgradeListeners.length) socket.destroy();
      for (const listener of upgradeListeners) listener.call(server, req, socket, head);
      return;
    }
    const { body, headers } = unavailableResponse(req);
    socket.end(`HTTP/1.1 503 Service Unavailable\r\n${Object.entries(headers).map(([name, value]) => `${name}: ${value}`).join('\r\n')}\r\n\r\n${body}`);
  };
  server.on('request', onRequest);
  server.on('upgrade', onUpgrade);

  const onConnection = (socket: Socket) => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  };
  server.on('connection', onConnection);

  const check = async () => {
    const controller = new AbortController();
    activeCheck = controller;
    const result = await checkBackendAvailability(controller);
    activeCheck = undefined;

    if (stopped) return;
    available = result.available;
    failureReason = result.reason;
    nextCheckAt = Date.now() + CHECK_INTERVAL_MS;
    if (available) {
      logger.log('HTTP 200: backend traffic enabled. Next check in 12 hours.');
      return;
    }

    // Close existing in-flight and WebSocket connections; new requests receive 503.
    for (const socket of sockets) socket.destroy();
    logger.warn(`${failureReason} Backend traffic blocked.${checkTimer ? ' Next check in 12 hours.' : ''}`);
  };

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    if (checkTimer) clearInterval(checkTimer);
    activeCheck?.abort();
    server.removeListener('connection', onConnection);
    server.removeListener('request', onRequest);
    server.removeListener('upgrade', onUpgrade);
    server.removeListener('close', cleanup);
    for (const listener of requestListeners) server.on('request', listener as (req: IncomingMessage, res: ServerResponse) => void);
    for (const listener of upgradeListeners) server.on('upgrade', listener as (req: IncomingMessage, socket: Socket, head: Buffer) => void);
    for (const socket of sockets) socket.destroy();
    sockets.clear();
  };
  server.once('close', cleanup);

  await check();
  if (!stopped && !available) {
    cleanup();
    throw new BackendUnavailableError(failureReason);
  }
  if (!stopped) {
    checkTimer = setInterval(check, CHECK_INTERVAL_MS);
    checkTimer.unref();
  }
}
