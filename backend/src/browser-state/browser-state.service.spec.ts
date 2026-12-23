import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { Model } from 'mongoose';
import { BrowserState } from './browser-state.entity';
import { browserStatePolicy, BrowserStateService } from './browser-state.service';

function setup() {
  const data = new Map<string, BrowserState>();
  const model = {
    findById: jest.fn((id: string) => ({ lean: () => ({ exec: async () => structuredClone(data.get(id) ?? null) }) })),
    create: jest.fn(async (record: BrowserState) => {
      if (data.has(record._id)) throw { code: 11000 };
      data.set(record._id, structuredClone(record));
      return record;
    }),
    updateOne: jest.fn((filter: { _id: string; revision: number }, update: { $set: Partial<BrowserState> }) => ({ exec: async () => {
      const record = data.get(filter._id);
      if (!record || record.revision !== filter.revision) return { matchedCount: 0 };
      data.set(filter._id, { ...record, ...structuredClone(update.$set), revision: record.revision + 1 });
      return { matchedCount: 1 };
    } })),
  };
  return { data, model, service: new BrowserStateService(model as unknown as Model<BrowserState>) };
}
const change = (key: string, value: string | null = 'saved', area = 'local') => ({ key, value, area });

describe('browser state persistence', () => {
  it('isolates browser sessions and origins without storing raw session tokens', () => {
    const { service } = setup();
    const token = 'a'.repeat(64);
    expect(service.identity(token, 'https://one.test')).not.toBe(token);
    expect(service.identity(token, 'https://one.test')).not.toBe(service.identity(token, 'https://two.test'));
    expect(service.identity(token, 'https://one.test')).not.toBe(service.identity('b'.repeat(64), 'https://one.test'));
    expect(() => service.identity('short', 'https://one.test')).toThrow(UnauthorizedException);
    expect(() => service.identity(token, 'file:///private')).toThrow(BadRequestException);
  });

  it('persists public state, rejects unknown keys and applies value limits', async () => {
    const { service } = setup();
    await service.write('session', [change('home_selected_language', 'gr')]);
    expect((await service.read('session')).entries[0].value).toBe('gr');
    await expect(service.write('session', [change('arbitrary-key')])).rejects.toThrow(BadRequestException);
    await expect(service.write('session', [change('home_selected_language', 'a'.repeat(600_001))])).rejects.toThrow(BadRequestException);
    await expect(service.write('session', [change('home_selected_language', 'en', 'invalid')])).rejects.toThrow(BadRequestException);
    expect((await service.read('different-session')).entries).toEqual([]);
  });

  it('requires authentication and isolates private documents by account', async () => {
    const { service } = setup();
    const key = 'gallerista:studio-document-preview:' + 'a'.repeat(32);
    await expect(service.write('session', [change(key)])).rejects.toThrow(UnauthorizedException);
    await service.write('session', [change(key, 'owner-one draft')], 'one');
    await service.write('session', [change(key, 'owner-two draft')], 'two');
    expect((await service.read('session')).entries).toEqual([]);
    expect((await service.read('session', 'one')).entries[0].value).toBe('owner-one draft');
    expect((await service.read('session', 'two')).entries[0].value).toBe('owner-two draft');
  });

  it('keeps deletion tombstones and filters expired session data', async () => {
    const { service, data } = setup();
    await service.write('session', [change('home_selected_language', 'gr'), change('collection-access-pin:gallery', '1234', 'session')]);
    await service.write('session', [change('home_selected_language', null)]);
    const record = data.get('session')!;
    record.entries.find((entry) => entry.key === 'collection-access-pin:gallery')!.expiresAt = new Date(Date.now() - 1);
    const saved = await service.read('session');
    expect(saved.entries).toHaveLength(1);
    expect(saved.entries[0].value).toBeNull();
    expect(browserStatePolicy('gallerista:studio-document-preview:' + 'a'.repeat(32))?.ttl).toBe(300_000);
    expect(record.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('retries concurrent saves without dropping another tab’s changes', async () => {
    const { service, model } = setup();
    await service.write('session', [change('home_selected_language', 'en')]);
    const original = model.updateOne.getMockImplementation()!;
    model.updateOne.mockImplementationOnce((filter, update) => ({ exec: async () => {
      await service.write('session', [change('pixieset-favorite-email', 'client@example.test')]);
      return original(filter, update).exec();
    } }));
    await service.write('session', [change('home_selected_language', 'gr')]);
    const saved = await service.read('session');
    expect(saved.entries.find((entry) => entry.key === 'home_selected_language')?.value).toBe('gr');
    expect(saved.entries.find((entry) => entry.key === 'pixieset-favorite-email')?.value).toBe('client@example.test');
  });

  it('bounds the total session instead of accepting unlimited anonymous state', async () => {
    const { service } = setup();
    await service.write('session', Array.from({ length: 10 }, (_, index) => change('pixieset-store-cart:' + index, 'a'.repeat(550_000))));
    await expect(service.write('session', [change('pixieset-store-cart:eleven', 'a'.repeat(550_000))])).rejects.toThrow(BadRequestException);
  });

  it('supports larger authenticated download handoffs without exposing them to anonymous readers', async () => {
    const { service } = setup();
    await service.write('session', [change('gallerista-favorite-download', 'a'.repeat(1_500_000), 'session')], 'owner');
    expect((await service.read('session', 'owner')).entries[0].value?.length).toBe(1_500_000);
    expect((await service.read('session')).entries).toEqual([]);
  });
});
