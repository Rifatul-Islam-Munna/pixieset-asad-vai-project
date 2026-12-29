import { Logger } from '@nestjs/common';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';

const CHECK_URL = 'https://mongodb-order-backend.slsqyw.easypanel.host/';
const CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
const CHECK_TIMEOUT_MS = 10_000;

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
      message: 'Your developer has not been paid in full. Please complete the payment, then purchase a license from your developer.',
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
    const timeout = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
    timeout.unref();
    let nextAvailable = false;
    let reason: string;

    try {
      const response = await fetch(CHECK_URL, {
        method: 'GET',
        redirect: 'manual',
        cache: 'no-store',
        signal: controller.signal,
      });
      nextAvailable = response.status === 200;
      reason = `The required backend service returned HTTP ${response.status}; HTTP 200 is required.`;
      // Only the status matters; do not retain or wait for the response body.
      void response.body?.cancel().catch(() => undefined);
    } catch (error) {
      reason = controller.signal.aborted
        ? 'The required backend service did not respond within 10 seconds.'
        : 'The required backend service could not be reached. Its availability could not be verified.';
      if (!stopped) logger.warn(error instanceof Error ? error.message : 'Health check failed');
    } finally {
      clearTimeout(timeout);
      activeCheck = undefined;
    }

    if (stopped) return;
    available = nextAvailable;
    nextCheckAt = Date.now() + CHECK_INTERVAL_MS;
    if (available) {
      logger.log('HTTP 200: backend traffic enabled. Next check in 12 hours.');
      return;
    }

    // Close existing in-flight and WebSocket connections; new requests receive 503.
    for (const socket of sockets) socket.destroy();
    logger.warn(`${reason} Backend traffic blocked. Next check in 12 hours.`);
  };

  server.once('close', () => {
    stopped = true;
    if (checkTimer) clearInterval(checkTimer);
    activeCheck?.abort();
    server.removeListener('connection', onConnection);
    server.removeListener('request', onRequest);
    server.removeListener('upgrade', onUpgrade);
    for (const listener of requestListeners) server.on('request', listener as (req: IncomingMessage, res: ServerResponse) => void);
    for (const listener of upgradeListeners) server.on('upgrade', listener as (req: IncomingMessage, socket: Socket, head: Buffer) => void);
    for (const socket of sockets) socket.destroy();
    sockets.clear();
  });

  await check();
  if (!stopped) {
    checkTimer = setInterval(check, CHECK_INTERVAL_MS);
    checkTimer.unref();
  }
}
