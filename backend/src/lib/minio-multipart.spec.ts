import {
  CompleteMultipartUploadCommand,
  ListPartsCommand,
} from '@aws-sdk/client-s3';
import { MinioService } from './minio.service';

function serviceWithSend(send: jest.Mock) {
  const service = Object.create(MinioService.prototype) as MinioService;
  Object.assign(service, {
    s3: { send },
    bucketName: 'gallerista',
    privateBucketName: 'gallerista-private',
  });
  return service;
}

describe('direct multipart upload completion', () => {
  it('uses storage-side ListParts ETags instead of browser-provided ETags', async () => {
    const send = jest.fn()
      .mockResolvedValueOnce({
        Parts: [
          { PartNumber: 1, ETag: '"storage-etag-1"', Size: 8 * 1024 * 1024 },
          { PartNumber: 2, ETag: '"storage-etag-2"', Size: 1024 },
        ],
        IsTruncated: false,
      })
      .mockResolvedValueOnce({});
    const service = serviceWithSend(send);

    await service.completeDirectMultipartUpload('user-1', {
      objectKey: 'direct/user-1/video.mp4',
      uploadId: 'upload-1',
      parts: [
        { partNumber: 1, etag: '' },
        { partNumber: 2, etag: '' },
      ],
    });

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0][0]).toBeInstanceOf(ListPartsCommand);
    const completion = send.mock.calls[1][0] as CompleteMultipartUploadCommand;
    expect(completion).toBeInstanceOf(CompleteMultipartUploadCommand);
    expect(completion.input.MultipartUpload?.Parts).toEqual([
      { PartNumber: 1, ETag: '"storage-etag-1"' },
      { PartNumber: 2, ETag: '"storage-etag-2"' },
    ]);
  });

  it('rejects incomplete part sequences before completing the upload', async () => {
    const send = jest.fn();
    const service = serviceWithSend(send);

    await expect(service.completeDirectMultipartUpload('user-1', {
      objectKey: 'direct/user-1/video.mp4',
      uploadId: 'upload-1',
      parts: [
        { partNumber: 1, etag: '' },
        { partNumber: 3, etag: '' },
      ],
    })).rejects.toThrow('Invalid multipart part sequence');

    expect(send).not.toHaveBeenCalled();
  });

  it('rejects completion when storage reports a missing part', async () => {
    const send = jest.fn().mockResolvedValueOnce({
      Parts: [{ PartNumber: 1, ETag: '"storage-etag-1"', Size: 100 }],
      IsTruncated: false,
    });
    const service = serviceWithSend(send);

    await expect(service.completeDirectMultipartUpload('user-1', {
      objectKey: 'direct/user-1/video.mp4',
      uploadId: 'upload-1',
      parts: [
        { partNumber: 1, etag: '' },
        { partNumber: 2, etag: '' },
      ],
    })).rejects.toThrow('Some multipart parts are missing');

    expect(send).toHaveBeenCalledTimes(1);
  });
});
