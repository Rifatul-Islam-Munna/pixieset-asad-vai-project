import { resolveStorageProviderConfig } from './storage-provider.config';

describe('storage provider configuration', () => {
  it('keeps existing Cloudflare R2 deployments working when provider is omitted', () => {
    expect(
      resolveStorageProviderConfig({
        endpoint: 'https://account.eu.r2.cloudflarestorage.com',
      }),
    ).toEqual({
      provider: 'r2',
      region: 'auto',
      forcePathStyle: true,
    });
  });

  it('resolves AWS S3 with a regional signing scope and virtual-host style by default', () => {
    expect(
      resolveStorageProviderConfig({
        provider: 's3',
        endpoint: 'https://s3.eu-west-1.amazonaws.com',
        region: 'eu-west-1',
      }),
    ).toEqual({
      provider: 's3',
      region: 'eu-west-1',
      forcePathStyle: true,
    });
  });

  it('resolves Bunny region, path-style addressing, and required-only checksums', () => {
    expect(
      resolveStorageProviderConfig({
        provider: 'bunny',
        endpoint: 'https://de-s3.storage.bunnycdn.com',
      }),
    ).toEqual({
      provider: 'bunny',
      region: 'de',
      forcePathStyle: true,
      requestChecksumCalculation: 'WHEN_REQUIRED',
    });
  });

  it('requires the automatic signing region for R2', () => {
    expect(() =>
      resolveStorageProviderConfig({
        provider: 'r2',
        endpoint: 'https://account.r2.cloudflarestorage.com',
        region: 'eu-west-1',
      }),
    ).toThrow('STORAGE_REGION must be auto');
  });

  it('rejects a Bunny region that does not match its endpoint', () => {
    expect(() =>
      resolveStorageProviderConfig({
        provider: 'bunny',
        endpoint: 'https://de-s3.storage.bunnycdn.com',
        region: 'uk',
      }),
    ).toThrow('does not match the Bunny endpoint region');
  });

  it('infers the AWS region from a regional AWS S3 endpoint', () => {
    expect(
      resolveStorageProviderConfig({
        provider: 's3',
        endpoint: 'https://s3.eu-west-1.amazonaws.com',
      }).region,
    ).toBe('eu-west-1');
  });

  it('rejects auto as a generic S3 signing region', () => {
    expect(() =>
      resolveStorageProviderConfig({
        provider: 's3',
        endpoint: 'https://s3.eu-west-1.amazonaws.com',
        region: 'auto',
      }),
    ).toThrow('actual S3 region');
  });

  it('rejects provider and endpoint mismatches', () => {
    expect(() =>
      resolveStorageProviderConfig({
        provider: 'r2',
        endpoint: 'https://s3.eu-west-1.amazonaws.com',
      }),
    ).toThrow('requires a Cloudflare R2 S3 endpoint');
    expect(() =>
      resolveStorageProviderConfig({
        provider: 'bunny',
        endpoint: 'https://storage.bunnycdn.com',
      }),
    ).toThrow('requires a regional Bunny S3 endpoint');
  });

  it('does not let R2 or Bunny endpoints fall through the generic S3 path', () => {
    expect(() =>
      resolveStorageProviderConfig({
        provider: 's3',
        endpoint: 'https://account.r2.cloudflarestorage.com',
      }),
    ).toThrow('Set STORAGE_PROVIDER to r2 or bunny');
    expect(() =>
      resolveStorageProviderConfig({
        provider: 's3',
        endpoint: 'https://de-s3.storage.bunnycdn.com',
      }),
    ).toThrow('Set STORAGE_PROVIDER to r2 or bunny');
  });

  it('honors an explicit path-style override for generic S3', () => {
    expect(
      resolveStorageProviderConfig({
        provider: 's3',
        endpoint: 'https://s3.eu-west-1.amazonaws.com',
        region: 'eu-west-1',
        forcePathStyle: 'true',
      }).forcePathStyle,
    ).toBe(true);
  });
});
