import { createServer, type Server } from 'node:http';

jest.mock('@nestjs/core', () => ({
  NestFactory: { create: jest.fn(), createApplicationContext: jest.fn() },
}));
jest.mock('./lib/runtime-role', () => ({
  runtimeRole: jest.fn(),
  startRuntimeDiagnostics: jest.fn(),
}));

describe('backend startup availability requirement', () => {
  let server: Server;
  let fetchMock: jest.SpyInstance;
  let exitMock: jest.SpyInstance;

  beforeEach(() => {
    server = createServer();
    fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    exitMock = jest.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'info').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    server.emit('close');
    jest.restoreAllMocks();
  });

  async function boot(role: 'api' | 'worker') {
    const app = {
      getHttpAdapter: () => ({ getInstance: () => ({ set: jest.fn() }) }),
      getHttpServer: () => server,
      use: jest.fn(),
      enableCors: jest.fn(),
      useGlobalPipes: jest.fn(),
      init: jest.fn().mockResolvedValue(undefined),
      listen: jest.fn().mockResolvedValue(undefined),
    };
    const worker = { enableShutdownHooks: jest.fn() };
    const loadAppModule = jest.fn();
    let factory!: { create: jest.Mock; createApplicationContext: jest.Mock };
    await jest.isolateModulesAsync(async () => {
      jest.doMock('./app.module', () => {
        loadAppModule();
        return { AppModule: class AppModule {} };
      });
      factory = require('@nestjs/core').NestFactory;
      factory.create.mockResolvedValue(app);
      factory.createApplicationContext.mockResolvedValue(worker);
      require('./lib/runtime-role').runtimeRole.mockReturnValue(role);
      require('./main');
      await new Promise<void>((resolve) => setImmediate(resolve));
    });
    return { app, worker, factory, loadAppModule };
  }

  it.each(['api', 'worker'] as const)('blocks %s initialization when startup status is not 200', async (role) => {
    fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    const { app, factory, loadAppModule } = await boot(role);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(factory.create).not.toHaveBeenCalled();
    expect(factory.createApplicationContext).not.toHaveBeenCalled();
    expect(loadAppModule).not.toHaveBeenCalled();
    expect(app.init).not.toHaveBeenCalled();
    expect(app.listen).not.toHaveBeenCalled();
    expect(exitMock).toHaveBeenCalledWith(78);
    expect(console.error).toHaveBeenCalledWith('[bootstrap] Backend startup failed.', expect.objectContaining({
      name: 'BackendUnavailableError',
      message: expect.stringContaining('Your developer has not been paid in full.'),
    }));
  });

  it('blocks API initialization on a network error', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    const { factory, app, loadAppModule } = await boot('api');
    expect(factory.create).not.toHaveBeenCalled();
    expect(loadAppModule).not.toHaveBeenCalled();
    expect(app.listen).not.toHaveBeenCalled();
    expect(exitMock).toHaveBeenCalledWith(78);
  });

  it('checks again before listening and exits if the dependency fails during initialization', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    const { factory, app } = await boot('api');
    expect(factory.create).toHaveBeenCalledTimes(1);
    expect(app.init).toHaveBeenCalledTimes(1);
    expect(app.listen).not.toHaveBeenCalled();
    expect(exitMock).toHaveBeenCalledWith(78);
  });

  it('starts the API only after successful availability checks', async () => {
    const { factory, app, loadAppModule } = await boot('api');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(loadAppModule).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.invocationCallOrder[0]).toBeLessThan(factory.create.mock.invocationCallOrder[0]);
    expect(fetchMock.mock.invocationCallOrder[1]).toBeLessThan(app.listen.mock.invocationCallOrder[0]);
    expect(app.listen).toHaveBeenCalledWith(process.env.PORT ?? 4000);
    expect(factory.createApplicationContext).not.toHaveBeenCalled();
    expect(exitMock).not.toHaveBeenCalled();
  });

  it('starts the background worker only after a successful availability check', async () => {
    const { factory, worker, app, loadAppModule } = await boot('worker');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(loadAppModule).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.invocationCallOrder[0]).toBeLessThan(factory.createApplicationContext.mock.invocationCallOrder[0]);
    expect(factory.create).not.toHaveBeenCalled();
    expect(worker.enableShutdownHooks).toHaveBeenCalledTimes(1);
    expect(app.listen).not.toHaveBeenCalled();
    expect(exitMock).not.toHaveBeenCalled();
  });
});
