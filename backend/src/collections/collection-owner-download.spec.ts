import { NotFoundException } from '@nestjs/common';
import { CollectionsService } from './collections.service';

jest.mock('src/image-metadata-ai/image-metadata-ai.service', () => ({ ImageMetadataAiService: class {} }));

const collectionId = '123456789012345678901234';
const imageId = '223456789012345678901234';
const query = (value: unknown) => ({
  select: () => ({ lean: async () => value }),
});

function fixture() {
  const service: any = Object.create(CollectionsService.prototype);
  service.collectionModel = { findOne: jest.fn(() => query({ _id: collectionId })) };
  service.imageModel = { findOne: jest.fn(() => query({
    url: 'https://cache.test/photo.avif',
    originalObjectKey: 'originals/owner/photo.tiff',
    originalFilename: 'photo.tiff',
  })) };
  service.minioService = { createBrowserDownloadUrl: jest.fn(async () => 'https://storage.test/signed') };
  return service;
}

describe('owner original photo downloads', () => {
  it('authorizes the gallery owner and signs the original with its actual filename', async () => {
    const service = fixture();
    expect(await service.ownerOriginalDownload('owner', collectionId, imageId)).toEqual({
      url: 'https://storage.test/signed', name: 'photo.tiff',
    });
    expect(service.collectionModel.findOne).toHaveBeenCalledWith({ _id: collectionId, userId: 'owner' });
    expect(service.imageModel.findOne).toHaveBeenCalledWith({ _id: imageId, collectionId });
    expect(service.minioService.createBrowserDownloadUrl).toHaveBeenCalledWith(
      'originals/owner/photo.tiff', 'photo.tiff', 300, true,
    );
  });

  it('rejects unauthorized collections without looking up or signing the photo', async () => {
    const service = fixture();
    service.collectionModel.findOne.mockReturnValue(query(null));
    await expect(service.ownerOriginalDownload('other', collectionId, imageId)).rejects.toBeInstanceOf(NotFoundException);
    expect(service.imageModel.findOne).not.toHaveBeenCalled();
    expect(service.minioService.createBrowserDownloadUrl).not.toHaveBeenCalled();
  });

  it('rejects an image outside the authorized collection', async () => {
    const service = fixture();
    service.imageModel.findOne.mockReturnValue(query(null));
    await expect(service.ownerOriginalDownload('owner', collectionId, imageId)).rejects.toBeInstanceOf(NotFoundException);
    expect(service.minioService.createBrowserDownloadUrl).not.toHaveBeenCalled();
  });
});
