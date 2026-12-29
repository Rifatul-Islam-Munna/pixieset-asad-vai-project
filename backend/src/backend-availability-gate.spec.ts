import { Logger } from '@nestjs/common';
import { once } from 'node:events';
import { createServer, request as httpRequest, type IncomingHttpHeaders, type Server } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { Server as SocketIoServer } from 'socket.io';
import { assertBackendAvailable, BackendUnavailableError, installBackendAvailabilityGate } from './backend-availability-gate';

const intervalMs = 12 * 60 * 60 * 1000;
const unavailableMessage = 'Your developer has not been paid in full. Please complete the payment, then purchase a license from your developer.';

describe('backend availability gate', () => {
  let server: Server;
  let handled: number;
  let fetchMock: jest.SpyInstance;
  let intervalSpy: jest.SpyInstance;

  beforeEach(() => {
    handled = 0;
    server = createServer((_req, res) => {
      handled++;
      res.end('ok');
    });
    fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    intervalSpy = jest.spyOn(globalThis, 'setInterval');
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    jest.restoreAllMocks();
  });

  const listen = () => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const start = async (isOriginAllowed?: (origin: string) => boolean) => {
    await installBackendAvailabilityGate(server, isOriginAllowed);
    await listen();
  };
  const request = (path = '/', method = 'GET', headers: Record<string, string> = {}) => new Promise<{ status: number | undefined; body: string; headers: IncomingHttpHeaders }>((resolve, reject) => {
    const req = httpRequest({
      host: '127.0.0.1',
      port: (server.address() as AddressInfo).port,
      path,
      method,
      headers,
      agent: false,
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(2000, () => req.destroy(new Error('Local test request timed out')));
    req.end();
  });
  const expectUnavailable = async (path = '/', method = 'GET', logReason?: string) => {
    const response = await request(path, method);
    expect(response.status).toBe(503);
    expect(response.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(response.headers['cache-control']).toBe('no-store');
    const body = JSON.parse(response.body);
    expect(body).toMatchObject({
      statusCode: 503,
      error: 'Service Unavailable',
      code: 'BACKEND_UNAVAILABLE',
      message: unavailableMessage,
      nextCheckAt: expect.any(String),
      retryAfterSeconds: expect.any(Number),
    });
    expect(Number(response.headers['retry-after'])).toBe(body.retryAfterSeconds);
    expect(body.retryAfterSeconds).toBeGreaterThan(0);
    expect(body.retryAfterSeconds).toBeLessThanOrEqual(intervalMs / 1000);
    expect(Number.isFinite(Date.parse(body.nextCheckAt))).toBe(true);
    if (logReason) expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining(logReason));
    return body;
  };
  const recheck = async () => {
    const call = intervalSpy.mock.calls.find(([, delay]) => delay === intervalMs);
    expect(call).toBeDefined();
    await (call![0] as () => Promise<void>)();
  };

  it('checks at startup, requires exact 200, and schedules checks every 12 hours', async () => {
    await start();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://mongodb-order-backend.slsqyw.easypanel.host/',
      expect.objectContaining({ method: 'GET', redirect: 'manual', cache: 'no-store', signal: expect.any(AbortSignal) }),
    );
    expect(intervalSpy).toHaveBeenCalledWith(expect.any(Function), intervalMs);
    await expect(request()).resolves.toMatchObject({ status: 200, body: 'ok' });
    await expect(request('/uploads/example.jpg')).resolves.toMatchObject({ status: 200, body: 'ok' });
    await expect(request('/api/test', 'OPTIONS')).resolves.toMatchObject({ status: 200, body: 'ok' });
  });

  it.each([201, 204, 301, 302, 401, 403, 404, 500, 503])('refuses startup on HTTP %s without opening a listener or scheduling retries', async (status) => {
    fetchMock.mockResolvedValue(new Response(null, { status }));
    await expect(assertBackendAvailable()).rejects.toThrow(BackendUnavailableError);
    await expect(start()).rejects.toThrow(`returned HTTP ${status}; HTTP 200 is required`);
    expect(server.listening).toBe(false);
    expect(intervalSpy).not.toHaveBeenCalled();
    expect(server.listenerCount('request')).toBe(1);
    expect(server.listenerCount('upgrade')).toBe(0);
    expect(handled).toBe(0);
  });

  it.each([201, 204, 301, 302, 401, 403, 404, 500, 503])('blocks running endpoints with the payment/license message after periodic status %s', async (status) => {
    await start();
    fetchMock.mockResolvedValueOnce(new Response(null, { status }));
    await recheck();
    for (const [path, method] of [['/', 'GET'], ['/api/test', 'POST'], ['/uploads/example.jpg', 'GET'], ['/api/test', 'OPTIONS']]) {
      await expectUnavailable(path, method, `returned HTTP ${status}; HTTP 200 is required`);
    }
    expect(handled).toBe(0);
    expect(server.listening).toBe(true);
  });

  it('refuses startup on connection failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(assertBackendAvailable()).rejects.toThrow('could not be reached');
    await expect(start()).rejects.toThrow(BackendUnavailableError);
    expect(server.listening).toBe(false);
    expect(intervalSpy).not.toHaveBeenCalled();
  });

  it('refuses startup when the 10-second deadline expires', async () => {
    const timeoutSpy = jest.spyOn(globalThis, 'setTimeout');
    for (const startup of [assertBackendAvailable, start]) {
      fetchMock.mockImplementationOnce((_url, options: RequestInit) => new Promise((_resolve, reject) => {
        options.signal!.addEventListener('abort', () => reject(options.signal!.reason), { once: true });
      }));
      const starting = startup();
      const rejected = expect(starting).rejects.toThrow('did not respond within 10 seconds');
      const deadline = timeoutSpy.mock.calls.filter(([, delay]) => delay === 10_000).at(-1);
      expect(deadline).toBeDefined();
      (deadline![0] as () => void)();
      await rejected;
    }
    expect(server.listening).toBe(false);
    expect(intervalSpy).not.toHaveBeenCalled();
  });

  it('keeps traffic blocked until the startup check completes', async () => {
    let completeCheck!: (response: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { completeCheck = resolve; }));
    const installing = installBackendAvailabilityGate(server);
    await listen();
    await expectUnavailable();
    completeCheck(new Response(null, { status: 200 }));
    await installing;
    await expect(request()).resolves.toMatchObject({ status: 200, body: 'ok' });
  });

  it('fails closed on network errors and recovers on the next successful check', async () => {
    await start();
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    await recheck();
    await expectUnavailable('/', 'GET', 'The required backend service could not be reached.');
    await recheck();
    await expect(request()).resolves.toMatchObject({ status: 200, body: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('aborts a hanging health check after 10 seconds and keeps the server available for recovery', async () => {
    await start();
    const timeoutSpy = jest.spyOn(globalThis, 'setTimeout');
    fetchMock.mockImplementationOnce((_url, options: RequestInit) => new Promise((_resolve, reject) => {
      options.signal!.addEventListener('abort', () => reject(options.signal!.reason), { once: true });
    }));
    const checking = recheck();
    const deadline = timeoutSpy.mock.calls.find(([, delay]) => delay === 10_000);
    expect(deadline).toBeDefined();
    (deadline![0] as () => void)();
    await checking;
    await expectUnavailable('/', 'GET', 'The required backend service did not respond within 10 seconds.');
    expect(server.listening).toBe(true);
    await recheck();
    await expect(request()).resolves.toMatchObject({ status: 200, body: 'ok' });
  });

  it('closes in-flight requests after a failed periodic check and resumes on recovery', async () => {
    server.removeAllListeners('request');
    server.on('request', (req, res) => {
      handled++;
      if (req.url !== '/pending') res.end('ok');
    });
    await start();
    const received = once(server, 'request');
    const pending = expect(request('/pending')).rejects.toMatchObject({ code: 'ECONNRESET' });
    await received;
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await recheck();
    await pending;
    await expectUnavailable();
    expect(handled).toBe(1);
    expect(server.listening).toBe(true);
    await recheck();
    await expect(request()).resolves.toMatchObject({ status: 200, body: 'ok' });
  });

  it('also closes upgraded WebSocket connections when a periodic check fails', async () => {
    server.on('upgrade', (_req, socket) => {
      socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');
    });
    await start();
    const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
    try {
      const response = once(socket, 'data');
      socket.write('GET /socket.io/ HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
      expect(String((await response)[0])).toContain('101 Switching Protocols');
      const closed = once(socket, 'close');
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
      await recheck();
      await closed;
      expect(server.listening).toBe(true);
      await expectUnavailable('/socket.io/');
    } finally {
      socket.destroy();
    }
  });

  it('returns the explanatory 503 for new WebSocket upgrade requests too', async () => {
    const upgraded = jest.fn();
    server.on('upgrade', upgraded);
    await start();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await recheck();
    const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
    try {
      let response = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk) => { response += chunk; });
      const ended = once(socket, 'end');
      socket.write('GET /socket.io/ HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
      await ended;
      expect(response).toContain('HTTP/1.1 503 Service Unavailable');
      const body = JSON.parse(response.split('\r\n\r\n')[1]);
      expect(body.message).toBe(unavailableMessage);
      expect(upgraded).not.toHaveBeenCalled();
    } finally {
      socket.destroy();
    }
  });

  it('gates the real Socket.IO HTTP handler and restores it after recovery', async () => {
    const io = new SocketIoServer(server, { serveClient: false, transports: ['websocket'] });
    try {
      await start();
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
      await recheck();
      await expectUnavailable('/socket.io/?EIO=4&transport=polling');
      expect(handled).toBe(0);
      await recheck();
      const response = await request('/socket.io/?EIO=4&transport=polling');
      expect(response.status).toBe(400);
      expect(handled).toBe(0);
    } finally {
      await new Promise<void>((resolve) => io.close(() => resolve()));
    }
  });

  it('preserves allowed browser preflights so frontend code can read the error JSON', async () => {
    await start((origin) => origin === 'https://gallerista.app');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await recheck();
    const preflight = await request('/api/test', 'OPTIONS', {
      Origin: 'https://gallerista.app',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://gallerista.app');
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');
    expect(preflight.headers['access-control-allow-headers']).toBe('authorization,content-type');
    expect(preflight.body).toBe('');
    const response = await request('/api/test', 'POST', { Origin: 'https://gallerista.app' });
    expect(response.status).toBe(503);
    expect(response.headers['access-control-allow-origin']).toBe('https://gallerista.app');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
    expect(response.headers['access-control-expose-headers']).toBe('Retry-After');
    expect(JSON.parse(response.body).message).toBe(unavailableMessage);
    const denied = await request('/api/test', 'POST', { Origin: 'https://untrusted.example' });
    expect(denied.status).toBe(503);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    expect(handled).toBe(0);
  });

  it('counts down retry timing until the next scheduled check', async () => {
    await start();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await recheck();
    const initial = await expectUnavailable();
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60 * 60 * 1000);
    const later = await expectUnavailable();
    expect(later.nextCheckAt).toBe(initial.nextCheckAt);
    expect(later.retryAfterSeconds).toBeLessThan(initial.retryAfterSeconds);
  });

  it('clears its periodic check when the server closes', async () => {
    const clearSpy = jest.spyOn(globalThis, 'clearInterval');
    await start();
    const checkTimer = intervalSpy.mock.results[0].value;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    expect(clearSpy).toHaveBeenCalledWith(checkTimer);
  });
});
