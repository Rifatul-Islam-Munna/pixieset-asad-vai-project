import { MinioService } from './minio.service';

describe('Bunny permanent public asset delivery', () => {
  function fixture(publicZone = true) {
    const service = Object.create(MinioService.prototype) as MinioService;
    const publicClient = publicZone ? { send: jest.fn() } : undefined;
    Object.assign(service, {
      storageProvider: 'bunny',
      publicAssetsS3: publicClient,
      publicAssetsBucketName: publicZone ? 'gallerista-public-assets' : '',
      publicAssetsBaseUrl: publicZone ? 'https://assets-example.b-cdn.net' : '',
    });
    return { service, publicClient };
  }

  it('uploads permanent public assets to the separate public zone and returns its Pull Zone URL', async () => {
    const { service, publicClient } = fixture();
    const file = {
      filename: 'brand-font.woff2',
      path: 'C:/uploads/brand-font.woff2',
      mimetype: 'font/woff2',
    } as Express.Multer.File;
    const upload = jest
      .spyOn(service as any, 'putLocalFileWithRetry')
      .mockResolvedValue(undefined);

    const url = await service.uploadPublicAsset(file);

    expect(upload).toHaveBeenCalledWith(
      'gallerista-public-assets',
      'public-assets/brand-font.woff2',
      file,
      publicClient,
    );
    expect(url).toBe(
      'https://assets-example.b-cdn.net/public-assets/brand-font.woff2',
    );
  });

  it('falls back to private signed asset delivery when no public zone is configured', async () => {
    const { service } = fixture(false);
    const signedUrl = 'https://de-s3.storage.bunnycdn.com/gallerista-originals/font.woff2?X-Amz-Signature=test';
    const upload = jest.spyOn(service, 'uploadFile').mockResolvedValue(signedUrl);

    await expect(service.uploadPublicAsset({
      filename: 'font.woff2',
    } as Express.Multer.File)).resolves.toBe(signedUrl);

    expect(upload).toHaveBeenCalledTimes(1);
  });
});
