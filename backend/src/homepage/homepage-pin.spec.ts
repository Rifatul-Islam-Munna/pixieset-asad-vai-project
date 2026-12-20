import { createHash } from 'crypto';
import { validateSync } from 'class-validator';
import { CreateHomepageSubdomainDto, UpdateHomepageSubdomainDto } from './dto/homepage-subdomain.dto';
import { hashHomepagePin, homepageCredential, verifyHomepageCredential, issueHomepageAccess, verifyHomepageAccess, HOMEPAGE_ACCESS_SECONDS, HomepageAttemptLimiter } from './homepage-pin';
import { HomepageService } from './homepage.service';
import { HomepageSchema } from './entities/homepage.entity';

describe('homepage PIN protection', () => {
  it('preserves existing password protection but allows individual public overrides', async () => {
    const legacy = createHash('sha256').update('owner:old-password').digest('hex');
    expect(await verifyHomepageCredential(homepageCredential(undefined, legacy), 'owner', 'old-password')).toBe(true);
    expect(homepageCredential('', legacy).hash).toBe('');
    expect(homepageCredential(undefined, undefined).hash).toBe('');
  });
  it('hashes numeric PINs independently, preserves leading zeroes and rejects invalid PINs', async () => {
    const first = await hashHomepagePin('012345');
    const second = await hashHomepagePin('012345');
    expect(first).not.toEqual(second);
    expect(first).not.toBe('012345');
    expect(await verifyHomepageCredential(homepageCredential(first), 'owner', '012345')).toBe(true);
    expect(await verifyHomepageCredential(homepageCredential(first), 'owner', '123456')).toBe(false);
    await expect(hashHomepagePin('123')).rejects.toThrow('Invalid PIN');
    await expect(hashHomepagePin('01234567890')).rejects.toThrow('Invalid PIN');
    await expect(hashHomepagePin('abcdef')).rejects.toThrow('Invalid PIN');
  });
  it('validates both PIN boundaries on create and update DTOs without coercing leading zeroes', () => {
    for (const Dto of [CreateHomepageSubdomainDto, UpdateHomepageSubdomainDto]) {
      const dto = Object.assign(new Dto(), { name: 'Test', slug: 'test' });
      expect(validateSync(dto)).toEqual([]);
      for (const pin of ['', '0123', '012345', '0123456789']) {
        expect(validateSync(Object.assign(dto, { pin }))).toEqual([]);
        expect(dto.pin).toBe(pin);
      }
      for (const pin of ['123', '01234567890', 'abcd', ' 0123', 1234]) {
        expect(validateSync(Object.assign(dto, { pin }))).toHaveLength(1);
      }
    }
  });
  it('scopes access to a site and invalidates old tokens when PIN changes or expires', async () => {
    const hash = await hashHomepagePin('123456');
    const changed = await hashHomepagePin('654321');
    const now = Date.now();
    const token = issueHomepageAccess(hash, 'owner:main:studio', now);
    expect(verifyHomepageAccess(hash, 'owner:main:studio', token, now)).toBe(true);
    expect(verifyHomepageAccess(hash, 'owner:other:wedding', token, now)).toBe(false);
    expect(verifyHomepageAccess(changed, 'owner:main:studio', token, now)).toBe(false);
    expect(verifyHomepageAccess(hash, 'owner:main:studio', token + '0', now)).toBe(false);
    expect(verifyHomepageAccess(hash, 'owner:main:studio', token, now + HOMEPAGE_ACCESS_SECONDS * 1000)).toBe(false);
  });
  it('limits attempts independently per site and resets after the window', () => {
    const limiter = new HomepageAttemptLimiter(2, 1000);
    expect(limiter.allow('a', 0)).toBe(true);
    expect(limiter.allow('a', 1)).toBe(true);
    expect(limiter.allow('a', 2)).toBe(false);
    expect(limiter.allow('b', 2)).toBe(true);
    expect(limiter.allow('a', 1000)).toBe(true);
  });
  it('stores separate fields for main and additional subdomains', () => {
    expect(HomepageSchema.path('mainPinHash')).toBeDefined();
    expect((HomepageSchema.path('subdomains') as any).schema.path('pinHash')).toBeDefined();
  });
  it('returns no protected data without the correct PIN and never shares access across sites', async () => {
    const hash = await hashHomepagePin('123456');
    const second = await hashHomepagePin('0123456789');
    const homepage = { userId: 'owner', slug: 'main-site', enabled: true, mainPinHash: hash, brandName: 'Studio', biography: 'private', show: { biography: true }, subdomains: [{ id: 'w', slug: 'wedding', name: 'Wedding', enabled: true, pinHash: second }, { id: 'p', slug: 'public-site', name: 'Public', enabled: true, pinHash: '' }] };
    const homepageModel = { findOne: jest.fn().mockReturnValue({ lean: async () => homepage }) };
    const collectionModel = { find: jest.fn().mockReturnValue({ sort: jest.fn().mockReturnThis(), lean: async () => [] }) };
    const settingModel = { findOne: jest.fn().mockReturnValue({ lean: async () => null }), find: jest.fn().mockReturnValue({ sort: jest.fn().mockReturnThis(), lean: async () => [] }) };
    const bookingModel = { findOne: jest.fn().mockReturnValue({ select: jest.fn().mockReturnThis(), lean: async () => null }) };
    const userModel = { findById: jest.fn().mockReturnValue({ select: jest.fn().mockReturnThis(), lean: async () => null }) };
    const service = new HomepageService(homepageModel as any, userModel as any, collectionModel as any, {} as any, settingModel as any, bookingModel as any, {} as any, {} as any);
    const locked = await service.getPublic('main-site');
    expect(locked).toMatchObject({ locked: true, hasPin: true, collections: [] });
    expect(locked).not.toHaveProperty('biography');
    expect(collectionModel.find).not.toHaveBeenCalled();
    expect((await service.getPublic('main-site', undefined, '654321')).locked).toBe(true);
    const unlocked = await service.getPublic('main-site', undefined, '123456');
    expect(unlocked).toMatchObject({ locked: false, biography: 'private' });
    const token = (unlocked as { accessToken?: string }).accessToken;
    expect(token).toBeTruthy();
    expect((await service.getPublic('main-site', token)).locked).toBe(false);
    expect((await service.getPublic('wedding', token)).locked).toBe(true);
    expect((await service.getPublic('wedding', undefined, '123456789')).locked).toBe(true);
    expect((await service.getPublic('wedding', undefined, '0123456789')).locked).toBe(false);
    expect((await service.getPublic('public-site')).locked).toBe(false);
  });
  it('owner changes and removes only the requested subdomain PIN and receives no credential hashes', async () => {
    const hash = await hashHomepagePin('123456');
    const legacy = createHash('sha256').update('owner:old-password').digest('hex');
    const row: any = { _id: 'homepage', userId: 'owner', slug: 'main-site', enabled: true, mainPinHash: hash, passwordHash: legacy, subdomains: [{ id: 'w', slug: 'wedding', name: 'Wedding', enabled: true, pinHash: '' }] };
    const doc = { toObject: () => ({ ...row }) };
    const homepageModel = { findOne: jest.fn().mockResolvedValue(doc), findOneAndUpdate: jest.fn(async (_query, update) => { row.subdomains[0].pinHash = update.$set['subdomains.$.pinHash']; return doc; }) };
    const userModel = { findById: jest.fn().mockReturnValue({ select: jest.fn().mockReturnThis(), lean: async () => ({ subdomainLimit: 2, planFeatures: { passwordProtection: true } }) }) };
    const service = new HomepageService(homepageModel as any, userModel as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    const result = await service.updateSubdomain('owner', 'w', { pin: '0123456789' });
    expect(homepageModel.findOneAndUpdate).toHaveBeenCalledWith({ userId: 'owner', 'subdomains.id': 'w' }, { $set: { 'subdomains.$.pinHash': expect.any(String) } }, { returnDocument: 'after' });
    expect(row.mainPinHash).toBe(hash);
    expect(await verifyHomepageCredential(homepageCredential(row.subdomains[0].pinHash), 'owner', '0123456789')).toBe(true);
    expect(result.sites).toEqual([expect.objectContaining({ id: 'main', hasPin: true }), expect.objectContaining({ id: 'w', hasPin: true })]);
    expect(result).not.toHaveProperty('passwordHash');
    expect(result).not.toHaveProperty('mainPinHash');
    expect(result.subdomains[0]).not.toHaveProperty('pinHash');
    const removed = await service.updateSubdomain('owner', 'w', { pin: '' });
    expect(row.mainPinHash).toBe(hash);
    expect(removed.sites[1]).toMatchObject({ hasPassword: false, hasPin: false });
  });
  it('creates a new subdomain with an optional PIN in the same database write', async () => {
    const row: any = { _id: 'homepage', userId: 'owner', slug: 'main-site', enabled: true, subdomains: [] };
    const doc: any = { ...row, save: jest.fn(async () => undefined), markModified: jest.fn(), toObject: () => ({ ...row, subdomains: doc.subdomains }) };
    const homepageModel = { findOne: jest.fn((query) => query.userId ? Promise.resolve(doc) : { select: jest.fn().mockReturnThis(), lean: async () => null }) };
    const userModel = { findById: jest.fn().mockReturnValue({ select: jest.fn().mockReturnThis(), lean: async () => ({ subdomainLimit: 5, planFeatures: { passwordProtection: true } }) }) };
    const service = new HomepageService(homepageModel as any, userModel as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    const protectedSite = await service.createSubdomain('owner', { name: 'Wedding', slug: 'wedding', pin: '0123' });
    expect(await verifyHomepageCredential(homepageCredential(doc.subdomains[0].pinHash), 'owner', '0123')).toBe(true);
    expect(protectedSite.sites[1]).toMatchObject({ hasPin: true, hasPassword: true });
    expect(protectedSite.subdomains[0]).not.toHaveProperty('pinHash');
    const publicSite = await service.createSubdomain('owner', { name: 'Public', slug: 'public-site' });
    expect(publicSite.sites[2]).toMatchObject({ hasPin: false, hasPassword: false });
    await expect(service.createSubdomain('owner', { name: 'Invalid', slug: 'invalid', pin: '123' })).rejects.toThrow('PIN must contain 4 to 10 digits');
    expect(doc.save).toHaveBeenCalledTimes(2);
  });
});
