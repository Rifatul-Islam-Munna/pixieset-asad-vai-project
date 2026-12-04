import { S3Client } from '@aws-sdk/client-s3';
import type { ConfigService } from '@nestjs/config';
import { MinioService } from './minio.service';

function bunnyStorage() {
  const service = Object.create(MinioService.prototype) as MinioService;
  const endpoint = 'https://de-s3.storage.bunnycdn.com';
  const client = new S3Client({
    region: 'de',
    endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: 'gallerista-originals',
      secretAccessKey: 'test-zone-password',
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  Object.assign(service, {
    s3: client,
    storageProvider: 'bunny',
    endpointUrl: endpoint,
    publicBaseUrl: endpoint + '/gallerista-originals',
    bucketName: 'gallerista-originals',
    privateBucketName: 'gallerista-originals',
    publicCacheBaseUrl: '',
  });
  return { service, client };
}

describe('Bunny browser asset URLs', () => {
  it('accepts STORAGE_PUBLIC_URL alone without public-zone credentials', async () => {
    const values: Record<string, string> = {
      STORAGE_PROVIDER: 'bunny',
      STORAGE_S3_URL: 'https://de-s3.storage.bunnycdn.com/gallerista-originals',
      STORAGE_ACCESS_KEY: 'gallerista-originals',
      STORAGE_SECRET_KEY: 'zone-secret',
      STORAGE_REGION: 'de',
      STORAGE_FORCE_PATH_STYLE: 'true',
      STORAGE_PUBLIC_BUCKET: 'legacy-r2-public-bucket',
      STORAGE_PUBLIC_URL: 'https://gallerista-originals.b-cdn.net',
      S3_RESULT_STORAGE_PUBLIC_URL: 'https://gallerista-cache.b-cdn.net',
    };
    const service = new MinioService({
      get: (key: string) => values[key],
    } as unknown as ConfigService);

    await service.onModuleInit();

    try {
      expect(service.isBunnyStorage()).toBe(true);
      expect(service.getOriginalStorageUrl('private-direct/owner/photo.png')).toBe('https://gallerista-originals.b-cdn.net/private-direct/owner/photo.png');
      await expect(service.createBrowserAssetUrl('private-direct/owner/photo.png')).resolves.toBe('https://gallerista-originals.b-cdn.net/private-direct/owner/photo.png');
      expect(service.isPublicCacheDeliveryEnabled()).toBe(true);
      expect(
        service.isPublicCacheUrl(
          'https://gallerista-cache.b-cdn.net/processed-v1/ab/cd/photo.avif',
        ),
      ).toBe(true);
    } finally {
      (service as unknown as { s3?: S3Client }).s3?.destroy();
    }
  });

  it('creates an inline presigned URL for a private original without a CDN', async () => {
    const { service, client } = bunnyStorage();
    try {
      const signed = new URL(
        await service.createBrowserAssetUrl('private-direct/user-1/photo.jpg'),
      );
      expect(signed.hostname).toBe('de-s3.storage.bunnycdn.com');
      expect(signed.pathname).toBe(
        '/gallerista-originals/private-direct/user-1/photo.jpg',
      );
      expect(signed.searchParams.get('X-Amz-Expires')).toBe('86400');
      expect(signed.searchParams.has('response-content-disposition')).toBe(
        false,
      );
      expect(service.getOriginalStorageUrl('private-direct/user-1/photo.jpg')).toBe('https://de-s3.storage.bunnycdn.com/gallerista-originals/private-direct/user-1/photo.jpg');
    } finally {
      client.destroy();
    }
  });

  it('recognizes legacy Bunny S3 object URLs separately from Pull Zone URLs', () => {
    const { service, client } = bunnyStorage();
    try {
      expect(
        service.isBunnyStorageObjectUrl(
          'https://de-s3.storage.bunnycdn.com/gallerista-originals/gallery-old.jpg',
        ),
      ).toBe(true);
      expect(
        service.isBunnyStorageObjectUrl(
          'https://img.gallerista.app/signed/image.avif',
        ),
      ).toBe(false);
      expect(service.getPublicCacheUrlRoot()).toBe('');
    } finally {
      client.destroy();
    }
  });

  it('accepts only warmed cache URLs from the configured public Pull Zone', () => {
    const { service, client } = bunnyStorage();
    try {
      Object.assign(service, {
        publicCacheBaseUrl: 'https://gallerista-cache.b-cdn.net',
      });
      expect(service.isPublicCacheDeliveryEnabled()).toBe(true);
      expect(
        service.isPublicCacheUrl(
          'https://gallerista-cache.b-cdn.net/processed-v1/ab/cd/image.avif',
        ),
      ).toBe(true);
      expect(
        service.isPublicCacheUrl(
          'https://de-s3.storage.bunnycdn.com/gallerista-originals/private-direct/photo.jpg',
        ),
      ).toBe(false);
      expect(
        service.isPublicCacheUrl(
          'https://another-pull-zone.b-cdn.net/processed-v1/image.avif',
        ),
      ).toBe(false);
    } finally {
      client.destroy();
    }
  });

  it('keeps private cache delivery disabled when STORAGE_PUBLIC_URL is not configured', () => {
    const { service, client } = bunnyStorage();
    try {
      expect(service.isPublicCacheDeliveryEnabled()).toBe(false);
      expect(
        service.isPublicCacheUrl(
          'https://gallerista-cache.b-cdn.net/processed-v1/image.avif',
        ),
      ).toBe(false);
    } finally {
      client.destroy();
    }
  });

  it('refreshes Bunny URLs inside payloads but leaves Imagor and external URLs unchanged', async () => {
    const { service, client } = bunnyStorage();
    try {
      const imagorUrl = 'https://img.gallerista.app/signed/image.avif';
      const result = await service.signBrowserAssetUrls({
        image: {
          url: 'https://de-s3.storage.bunnycdn.com/gallerista-originals/direct/user-1/photo.jpg',
        },
        imagorUrl,
      });
      expect(result.image.url).toContain('X-Amz-Signature=');
      expect(result.imagorUrl).toBe(imagorUrl);
    } finally {
      client.destroy();
    }
  });
});
