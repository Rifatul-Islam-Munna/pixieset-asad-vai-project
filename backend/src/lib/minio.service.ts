import {
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutBucketCorsCommand,
  PutBucketPolicyCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { HttpException, HttpStatus, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream, createWriteStream } from 'fs';
import { unlink } from 'fs/promises';
import { randomUUID } from 'crypto';
import { extname, join } from 'path';
import { cwd } from 'process';
import { Readable } from 'stream';
import { finished, pipeline } from 'stream/promises';

const DEFAULT_BUCKET_NAME = 'gallerista.app';
const IMAGE_MAX_BYTES = 150 * 1024 * 1024;
const VIDEO_MAX_BYTES = 2 * 1024 * 1024 * 1024;

function parseS3ApiUrl(value: string, fallbackBucket: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return undefined;
    const pathParts = url.pathname.split('/').filter(Boolean);
    const bucket = decodeURIComponent(pathParts[0] || fallbackBucket).trim();
    if (!bucket) return undefined;
    const endpoint = url.origin;
    return {
      endpoint,
      bucket,
      apiBaseUrl: `${endpoint}/${encodeURIComponent(bucket)}`,
      isCloudflareR2: url.hostname.endsWith('.r2.cloudflarestorage.com'),
    };
  } catch {
    return undefined;
  }
}

@Injectable()
export class MinioService implements OnModuleInit {
  private readonly logger = new Logger(MinioService.name);
  private s3?: S3Client;
  private bucketName = DEFAULT_BUCKET_NAME;
  private privateBucketName = `${DEFAULT_BUCKET_NAME}-private`;
  private endpointUrl = '';
  private publicBaseUrl = '';
  private isCloudflareR2 = false;

  constructor(private readonly configService: ConfigService) {}

  async onModuleInit() {
    const rawS3Url =
      this.configService.get<string>('STORAGE_S3_URL')?.trim() ||
      this.configService.get<string>('R2_S3_API_URL')?.trim() ||
      this.configService.get<string>('MINIO_URL')?.trim() ||
      '';
    const configuredBucket =
      this.configService.get<string>('STORAGE_BUCKET')?.trim() ||
      this.configService.get<string>('MINIO_BUCKET')?.trim() ||
      DEFAULT_BUCKET_NAME;
    const connection = parseS3ApiUrl(rawS3Url, configuredBucket);
    const accessKeyId =
      this.configService.get<string>('STORAGE_ACCESS_KEY')?.trim() ||
      this.configService.get<string>('R2_ACCESS_KEY_ID')?.trim() ||
      this.configService.get<string>('MINIO_ACCESS_KEY')?.trim();
    const secretAccessKey =
      this.configService.get<string>('STORAGE_SECRET_KEY')?.trim() ||
      this.configService.get<string>('R2_SECRET_ACCESS_KEY')?.trim() ||
      this.configService.get<string>('MINIO_SECRET_KEY')?.trim();
    const region =
      this.configService.get<string>('STORAGE_REGION')?.trim() ||
      (connection?.isCloudflareR2
        ? 'auto'
        : this.configService.get<string>('MINIO_REGION')?.trim() || 'us-east-1');
    const hasStoragePathStyle =
      this.configService.get<string>('STORAGE_FORCE_PATH_STYLE') !== undefined;
    const forcePathStyle = hasStoragePathStyle
      ? this.configBoolean('STORAGE_FORCE_PATH_STYLE', connection?.isCloudflareR2 ?? false)
      : connection?.isCloudflareR2
        ? true
        : this.configBoolean('MINIO_FORCE_PATH_STYLE', false);
    const explicitPublicUrl =
      this.configService.get<string>('STORAGE_PUBLIC_URL')?.trim() ||
      this.configService.get<string>('R2_PUBLIC_URL')?.trim() ||
      '';

    if (!connection || !accessKeyId || !secretAccessKey) {
      this.logger.error(
        'Object storage is not configured. Set STORAGE_S3_URL, STORAGE_ACCESS_KEY, and STORAGE_SECRET_KEY.',
      );
      return;
    }

    this.endpointUrl = connection.endpoint;
    const connectionBucket = connection.bucket;
    const configuredPublicBucket =
      this.configService.get<string>('STORAGE_PUBLIC_BUCKET')?.trim() || '';
    const configuredPrivateBucket =
      this.configService.get<string>('STORAGE_PRIVATE_BUCKET')?.trim() || '';
    if (connectionBucket.toLowerCase().endsWith('-private')) {
      this.privateBucketName = configuredPrivateBucket || connectionBucket;
      this.bucketName =
        configuredPublicBucket ||
        connectionBucket.replace(/-private$/i, '') ||
        connectionBucket;
    } else {
      this.bucketName = configuredPublicBucket || connectionBucket;
      this.privateBucketName =
        configuredPrivateBucket || `${connectionBucket}-private`;
    }
    this.isCloudflareR2 = connection.isCloudflareR2;
    this.publicBaseUrl =
      explicitPublicUrl.replace(/\/+$/, '') ||
      `${connection.endpoint}/${encodeURIComponent(this.bucketName)}`;

    this.s3 = new S3Client({
      region,
      endpoint: this.endpointUrl,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle,
    });

    await this.createBucketIfNotExists(this.privateBucketName);
    await this.enablePrivateUploadCors(this.privateBucketName);

    if (this.isCloudflareR2) {
      this.logger.log(`Cloudflare R2 storage configured for bucket '${this.bucketName}'.`);
      if (!explicitPublicUrl) {
        this.logger.warn(
          'R2 S3 API URLs are private for asset delivery. Enable an r2.dev/custom domain and set STORAGE_PUBLIC_URL for public galleries.',
        );
      }
      await this.enablePublicAssetCors(this.bucketName);
      return;
    }

    await this.createBucketIfNotExists(this.bucketName);
    await this.makeBucketPublic(this.bucketName);
    await this.enablePublicAssetCors(this.bucketName);
  }

  async createBucketIfNotExists(bucketName: string) {
    if (!this.s3) return;
    try {
      await this.s3.send(new CreateBucketCommand({ Bucket: bucketName }));
      this.logger.log(`Bucket '${bucketName}' created or already exists.`);
    } catch (error: any) {
      if (error?.name === 'BucketAlreadyOwnedByYou' || error?.name === 'BucketAlreadyExists') {
        this.logger.log(`Bucket '${bucketName}' already exists.`);
      } else {
        this.logger.warn(`MinIO bucket creation failed: ${error?.message || error}`);
      }
    }
  }

  async makeBucketPublic(bucketName: string) {
    if (!this.s3) return;
    const policy = {
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'PublicRead',
          Effect: 'Allow',
          Principal: '*',
          Action: ['s3:GetObject'],
          Resource: [`arn:aws:s3:::${bucketName}/*`],
        },
      ],
    };

    try {
      await this.s3.send(new PutBucketPolicyCommand({ Bucket: bucketName, Policy: JSON.stringify(policy) }));
    } catch (error: any) {
      this.logger.warn(`MinIO bucket policy failed: ${error?.message || error}`);
    }
  }

  async enablePublicAssetCors(bucketName: string) {
    if (!this.s3) return;
    try {
      await this.s3.send(
        new PutBucketCorsCommand({
          Bucket: bucketName,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedHeaders: ['*'],
                AllowedMethods: ['GET', 'HEAD', 'PUT'],
                AllowedOrigins: ['*'],
                ExposeHeaders: ['ETag', 'Content-Length', 'Content-Type'],
                MaxAgeSeconds: 86400,
              },
            ],
          },
        }),
      );
    } catch (error: any) {
      this.logger.warn(`Object storage CORS setup failed: ${error?.message || error}`);
    }
  }

  async enablePrivateUploadCors(bucketName: string) {
    if (!this.s3) return;
    try {
      await this.s3.send(
        new PutBucketCorsCommand({
          Bucket: bucketName,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedHeaders: ['*'],
                // Private originals are fetched directly by the authorized
                // browser using short-lived presigned GET URLs. PUT remains for
                // direct uploads; no credentials/cookies are sent cross-origin.
                AllowedMethods: ['GET', 'HEAD', 'PUT'],
                AllowedOrigins: ['*'],
                ExposeHeaders: ['ETag', 'Content-Length', 'Content-Type', 'Content-Disposition'],
                MaxAgeSeconds: 86400,
              },
            ],
          },
        }),
      );
    } catch (error: any) {
      this.logger.warn(
        `Private object-storage CORS setup failed: ${error?.message || error}`,
      );
    }
  }

  private async putLocalFileWithRetry(
    bucket: string,
    key: string,
    file: Express.Multer.File,
  ) {
    if (!this.s3)
      throw new HttpException(
        'Object storage is not configured',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );

    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const body = createReadStream(file.path);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 120_000);
      try {
        await this.s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: body,
            ContentType: file.mimetype,
          }),
          { abortSignal: controller.signal },
        );
        await finished(body);
        return;
      } catch (error) {
        lastError = error;
        if (attempt < 3) {
          await new Promise((resolve) =>
            setTimeout(resolve, 350 * 2 ** (attempt - 1)),
          );
        }
      } finally {
        clearTimeout(timeout);
        body.destroy();
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('Object storage upload failed');
  }

  async uploadFile(file: Express.Multer.File) {
    try {
      await this.putLocalFileWithRetry(
        this.bucketName,
        file.filename,
        file,
      );
      return this.publicUrl(file.filename);
    } catch (error) {
      this.logger.error(
        `Error uploading file: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new HttpException(
        'Failed to upload file',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  async uploadPrivateFile(file: Express.Multer.File, objectKey: string) {
    try {
      await this.putLocalFileWithRetry(
        this.privateBucketName,
        objectKey,
        file,
      );
      return {
        objectKey,
        size: Math.max(0, Number(file.size ?? 0)),
        contentType: file.mimetype,
      };
    } catch (error) {
      this.logger.error(
        `Error uploading private file: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new HttpException(
        'Failed to upload private file',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  async createDirectUpload(
    userId: string,
    input: { name: string; type: string; size: number },
    options: { privateImage?: boolean; scope?: string } = {},
  ) {
    if (!this.s3) throw new HttpException('Object storage is not configured', HttpStatus.INTERNAL_SERVER_ERROR);
    const size = Math.max(0, Number(input.size));
    const type = String(input.type || '').toLowerCase();
    const isVideo = type.startsWith('video/');
    const isImage = type.startsWith('image/');
    if (!isImage && !isVideo) throw new HttpException('Only image and video files are allowed', HttpStatus.BAD_REQUEST);
    if (!size || size > (isVideo ? VIDEO_MAX_BYTES : IMAGE_MAX_BYTES)) {
      throw new HttpException(isVideo ? 'Each video must be 2 GB or smaller' : 'Each image must be 150 MB or smaller', HttpStatus.BAD_REQUEST);
    }
    const extension = extname(String(input.name || '')).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 12);
    const privateImage = isImage && options.privateImage === true;
    const scope = this.normalizeDirectScope(options.scope);
    const objectKey =
      `${privateImage ? 'private-direct' : 'direct'}/${userId}/` +
      `${scope ? `${scope}/` : ''}${randomUUID()}${extension}`;
    const bucket = privateImage ? this.privateBucketName : this.bucketName;
    const multipart = isVideo || size > 32 * 1024 * 1024;
    if (!multipart) {
      const uploadUrl = await getSignedUrl(this.s3, new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        ContentType: type,
      }), { expiresIn: 60 * 60 });
      return { objectKey, strategy: 'single' as const, uploadUrl, expiresInSeconds: 60 * 60 };
    }
    const partSize =
      size < 256 * 1024 * 1024
        ? 8 * 1024 * 1024
        : size >= 1024 * 1024 * 1024
          ? 32 * 1024 * 1024
          : 16 * 1024 * 1024;
    const created = await this.s3.send(new CreateMultipartUploadCommand({
      Bucket: bucket,
      Key: objectKey,
      ContentType: type,
    }));
    if (!created.UploadId) throw new HttpException('Could not start multipart upload', HttpStatus.INTERNAL_SERVER_ERROR);
    const partCount = Math.ceil(size / partSize);
    const parts: { partNumber: number; url: string }[] = [];
    // Keep multipart URL signing bounded without changing part sizes or URLs.
    for (let offset = 0; offset < partCount; offset += 8) {
      parts.push(...await Promise.all(Array.from({ length: Math.min(8, partCount - offset) }, async (_, index) => ({
        partNumber: offset + index + 1,
        url: await getSignedUrl(this.s3!, new UploadPartCommand({
          Bucket: bucket,
          Key: objectKey,
          UploadId: created.UploadId,
          PartNumber: offset + index + 1,
        }), { expiresIn: 60 * 60 }),
      }))));
    }
    return { objectKey, strategy: 'multipart' as const, uploadId: created.UploadId, partSize, parts, expiresInSeconds: 60 * 60 };
  }

  async completeDirectMultipartUpload(
    userId: string,
    input: { objectKey: string; uploadId: string; parts: Array<{ partNumber: number; etag: string }> },
    scope?: string,
  ) {
    if (!this.s3) throw new HttpException('Object storage is not configured', HttpStatus.INTERNAL_SERVER_ERROR);
    const objectKey = this.assertDirectObjectKey(userId, input.objectKey, scope);
    if (!input.uploadId || !Array.isArray(input.parts) || !input.parts.length)
      throw new HttpException('Invalid multipart upload completion', HttpStatus.BAD_REQUEST);
    await this.s3.send(new CompleteMultipartUploadCommand({
      Bucket: this.directBucket(objectKey),
      Key: objectKey,
      UploadId: input.uploadId,
      MultipartUpload: {
        Parts: input.parts
          .map((part) => ({ PartNumber: Number(part.partNumber), ETag: String(part.etag || '') }))
          .sort((a, b) => Number(a.PartNumber) - Number(b.PartNumber)),
      },
    }));
    return { objectKey };
  }

  async recoverDirectMultipartUpload(
    userId: string,
    input: {
      objectKey: string;
      uploadId: string;
      expectedPartCount: number;
      expectedSize: number;
    },
    scope?: string,
  ) {
    if (!this.s3)
      throw new HttpException(
        'Object storage is not configured',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    const objectKey = this.assertDirectObjectKey(
      userId,
      input.objectKey,
      scope,
    );
    if (!input.uploadId || input.expectedPartCount <= 0) return false;

    const listed = await this.s3.send(
      new ListPartsCommand({
        Bucket: this.directBucket(objectKey),
        Key: objectKey,
        UploadId: input.uploadId,
      }),
    );
    const parts = (listed.Parts ?? [])
      .filter(
        (part) =>
          Number(part.PartNumber) > 0 &&
          Boolean(part.ETag) &&
          Number(part.Size ?? 0) > 0,
      )
      .map((part) => ({
        PartNumber: Number(part.PartNumber),
        ETag: String(part.ETag),
        Size: Math.max(0, Number(part.Size ?? 0)),
      }))
      .sort((a, b) => a.PartNumber - b.PartNumber);

    if (parts.length !== Math.max(1, Number(input.expectedPartCount))) {
      return false;
    }
    const uploadedBytes = parts.reduce((sum, part) => sum + part.Size, 0);
    if (
      Math.max(0, Number(input.expectedSize)) > 0 &&
      uploadedBytes !== Math.max(0, Number(input.expectedSize))
    ) {
      return false;
    }

    await this.s3.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.directBucket(objectKey),
        Key: objectKey,
        UploadId: input.uploadId,
        MultipartUpload: {
          Parts: parts.map(({ PartNumber, ETag }) => ({
            PartNumber,
            ETag,
          })),
        },
      }),
    );
    return true;
  }

  async verifyDirectUpload(
    userId: string,
    input: { objectKey: string; name: string; type: string; size: number },
    scope?: string,
  ) {
    if (!this.s3) throw new HttpException('Object storage is not configured', HttpStatus.INTERNAL_SERVER_ERROR);
    const objectKey = this.assertDirectObjectKey(userId, input.objectKey, scope);
    const head = await this.s3.send(
      new HeadObjectCommand({ Bucket: this.directBucket(objectKey), Key: objectKey }),
    );
    const actualSize = Math.max(0, Number(head.ContentLength ?? 0));
    const expectedSize = Math.max(0, Number(input.size ?? 0));
    const contentType = String(head.ContentType || input.type || '').toLowerCase();
    const isVideo = contentType.startsWith('video/');
    const isImage = contentType.startsWith('image/');
    if (!isImage && !isVideo) throw new HttpException('Only image and video files are allowed', HttpStatus.BAD_REQUEST);
    if (!actualSize || actualSize > (isVideo ? VIDEO_MAX_BYTES : IMAGE_MAX_BYTES) || actualSize !== expectedSize) {
      throw new HttpException('Uploaded file size does not match', HttpStatus.BAD_REQUEST);
    }
    return {
      objectKey,
      size: actualSize,
      type: contentType,
      url: objectKey.startsWith('private-direct/') ? '' : this.publicUrl(objectKey),
      name: String(input.name || (isVideo ? 'video' : 'image')),
    };
  }

  async promoteDirectUploadToPublic(
    userId: string,
    input: { objectKey: string; name: string; type: string; size: number },
    destinationKey: string,
  ) {
    if (!this.s3)
      throw new HttpException(
        'Object storage is not configured',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    const verified = await this.verifyDirectUpload(userId, input);
    const key = String(destinationKey || '')
      .trim()
      .replace(/^\/+/, '');
    if (!key || key.includes('..')) {
      throw new HttpException(
        'Invalid destination object key',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (!verified.objectKey.startsWith('private-direct/')) {
      return {
        objectKey: verified.objectKey,
        url: verified.url || this.publicUrl(verified.objectKey),
        size: verified.size,
        type: verified.type,
      };
    }

    const encodedSourceKey = verified.objectKey
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
    const copySource = `${this.privateBucketName}/${encodedSourceKey}`;
    let lastError: unknown;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await this.s3.send(
          new CopyObjectCommand({
            Bucket: this.bucketName,
            Key: key,
            CopySource: copySource,
            ContentType: verified.type,
            MetadataDirective: 'REPLACE',
          }),
          { abortSignal: AbortSignal.timeout(60_000) },
        );
        return {
          objectKey: key,
          url: this.publicUrl(key),
          size: verified.size,
          type: verified.type,
        };
      } catch (error) {
        lastError = error;
        if (attempt < 3) {
          await new Promise((resolve) =>
            setTimeout(resolve, 350 * 2 ** (attempt - 1)),
          );
        }
      }
    }

    this.logger.error(
      `Error promoting direct upload: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
    throw new HttpException(
      'Raw image could not be promoted to the gallery bucket',
      HttpStatus.BAD_GATEWAY,
    );
  }

  async downloadDirectUpload(userId: string, input: { objectKey: string; name: string; type: string; size: number }) {
    const verified = await this.verifyDirectUpload(userId, input);
    const path = join(cwd(), 'uploads', `direct-${randomUUID()}${extname(verified.name)}`);
    let lastError: unknown;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      let body: Readable | undefined;
      let stallTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        const response = await this.s3!.send(
          new GetObjectCommand({
            Bucket: this.directBucket(verified.objectKey),
            Key: verified.objectKey,
          }),
          { abortSignal: AbortSignal.timeout(120_000) },
        );
        if (!response.Body)
          throw new HttpException(
            'Uploaded file is unavailable',
            HttpStatus.BAD_REQUEST,
          );

        body = response.Body as Readable;
        const armStallTimer = () => {
          if (stallTimer) clearTimeout(stallTimer);
          stallTimer = setTimeout(() => {
            body?.destroy(new Error('R2 download stalled'));
          }, 45_000);
        };
        body.on('data', armStallTimer);
        armStallTimer();

        try {
          await pipeline(body, createWriteStream(path));
        } finally {
          if (stallTimer) clearTimeout(stallTimer);
          body.off('data', armStallTimer);
        }

        return {
          fieldname: 'files',
          originalname: verified.name,
          encoding: '7bit',
          mimetype: verified.type,
          destination: join(cwd(), 'uploads'),
          filename: `${randomUUID()}${extname(verified.name)}`,
          path,
          size: verified.size,
        } as Express.Multer.File;
      } catch (error) {
        lastError = error;
        if (stallTimer) clearTimeout(stallTimer);
        body?.destroy();
        await unlink(path).catch(() => undefined);
        if (attempt < 3) {
          await new Promise((resolve) =>
            setTimeout(resolve, 350 * 2 ** (attempt - 1)),
          );
        }
      }
    }

    this.logger.error(
      `Error downloading direct upload: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
    throw new HttpException(
      'Uploaded file could not be downloaded from storage',
      HttpStatus.BAD_GATEWAY,
    );
  }

  async deleteDirectUpload(userId: string, objectKey: string) {
    const key = this.assertDirectObjectKey(userId, objectKey);
    if (key.startsWith('private-direct/')) return this.deletePrivateFile(key);
    return this.deleteService(key);
  }

  private normalizeDirectScope(scope?: string) {
    const raw = String(scope ?? '').trim();
    if (!raw) return '';
    const parts = raw.split('/').filter(Boolean);
    if (
      !parts.length ||
      parts.some((part) => !/^[a-zA-Z0-9_-]+$/.test(part))
    ) {
      throw new HttpException('Invalid direct upload scope', HttpStatus.BAD_REQUEST);
    }
    return parts.join('/');
  }

  private assertDirectObjectKey(
    userId: string,
    objectKey: string,
    scope?: string,
  ) {
    const value = String(objectKey || '').trim();
    const normalizedScope = this.normalizeDirectScope(scope);
    const publicPrefix = `direct/${userId}/`;
    const privatePrefix = `private-direct/${userId}/`;
    const validPrefix =
      value.startsWith(publicPrefix) || value.startsWith(privatePrefix);
    const validScope =
      !normalizedScope ||
      value.startsWith(`${publicPrefix}${normalizedScope}/`) ||
      value.startsWith(`${privatePrefix}${normalizedScope}/`);
    if (!validPrefix || !validScope || value.includes('..')) {
      throw new HttpException(
        'Direct upload does not belong to this collection',
        HttpStatus.BAD_REQUEST,
      );
    }
    return value;
  }

  private directBucket(objectKey: string) {
    return objectKey.startsWith('private-direct/')
      ? this.privateBucketName
      : this.bucketName;
  }

  getPrivateBucketName() {
    return this.privateBucketName;
  }

  private publicUrl(objectKey: string) {
    const encodedKey = objectKey
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
    return `${this.publicBaseUrl}/${encodedKey}`;
  }

  private configBoolean(key: string, fallback: boolean) {
    const raw = this.configService.get<string>(key);
    if (raw === undefined || raw === null || raw.trim() === '') return fallback;
    return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
  }

  async openReadStream(fileReference: string) {
    const fileName = this.objectKey(fileReference);
    if (!fileName) throw new HttpException('Invalid file name', HttpStatus.BAD_REQUEST);
    if (!this.s3) throw new HttpException('Object storage is not configured', HttpStatus.INTERNAL_SERVER_ERROR);
    const response = await this.s3.send(new GetObjectCommand({ Bucket: this.bucketName, Key: fileName }));
    if (!response.Body) throw new HttpException('File is unavailable', HttpStatus.NOT_FOUND);
    return {
      body: response.Body as Readable,
      contentLength: Math.max(0, Number(response.ContentLength ?? 0)),
      contentType: String(response.ContentType || 'application/octet-stream'),
    };
  }

  async createDownloadUrl(reference: string, filename: string, expiresIn: number, privateObject = false) {
    if (!this.s3) throw new HttpException('Object storage is not configured', HttpStatus.SERVICE_UNAVAILABLE);
    if (!Number.isFinite(expiresIn) || expiresIn < 1 || expiresIn > 86400) {
      throw new HttpException('Download link expired', HttpStatus.GONE);
    }
    if (!privateObject && /^https?:\/\//i.test(reference)) {
      const url = new URL(reference);
      if (![this.endpointUrl, this.publicBaseUrl].some((base) => base && url.origin === new URL(base).origin)) {
        throw new HttpException('This legacy photo must be moved to object storage before direct download', HttpStatus.BAD_REQUEST);
      }
    }
    const key = privateObject ? String(reference || '').trim().replace(/^\/+/, '') : this.objectKey(reference);
    if (!key || key.includes('..') || reference.startsWith('/uploads/')) {
      throw new HttpException('Photo is unavailable in object storage', HttpStatus.NOT_FOUND);
    }
    const safeFilename = String(filename || 'photo').replace(/[\r\n\x00-\x1f]/g, '').slice(0, 220);
    return getSignedUrl(this.s3, new GetObjectCommand({
      Bucket: privateObject ? this.privateBucketName : this.bucketName,
      Key: key,
      ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename)}`,
      ResponseCacheControl: 'private, no-store',
    }), { expiresIn });
  }

  /**
   * Returns a URL that the browser can fetch directly. Object-storage keys
   * become short-lived presigned URLs; legacy public URLs remain where they
   * already live, so photo bytes are never copied or migrated by the backend.
   */
  async createBrowserDownloadUrl(reference: string, filename: string, expiresIn: number, privateObject = false) {
    const value = String(reference || '').trim();
    if (!privateObject) {
      if (value.startsWith('/uploads/') || value.startsWith('uploads/')) {
        const apiBase = String(
          this.configService.get<string>('PUBLIC_API_URL') ||
          (this.configService.get<string>('NODE_ENV') === 'production'
            ? 'https://ai-photo-book-moment-backend.wrtsxa.easypanel.host'
            : `http://localhost:${this.configService.get<string>('PORT') || '4000'}`),
        ).trim().replace(/\/+$/, '');
        const path = value.startsWith('/') ? value : `/${value}`;
        return new URL(path, `${apiBase}/`).toString();
      }
      if (value.startsWith('http://') || value.startsWith('https://')) {
        const url = new URL(value);
        if (url.pathname.startsWith('/uploads/')) {
          const apiBase = String(
            this.configService.get<string>('PUBLIC_API_URL') ||
            this.configService.get<string>('PUBLIC_BASE_URL') ||
            (this.configService.get<string>('NODE_ENV') === 'production'
              ? 'https://ai-photo-book-moment-backend.wrtsxa.easypanel.host'
              : `http://localhost:${this.configService.get<string>('PORT') || '4000'}`),
          ).trim().replace(/\/$/, '');
          return new URL(url.pathname + url.search, `${apiBase}/`).toString();
        }
        const storageOrigins = new Set<string>();
        if (this.endpointUrl) storageOrigins.add(new URL(this.endpointUrl).origin);
        if (this.publicBaseUrl) storageOrigins.add(new URL(this.publicBaseUrl).origin);
        if (!storageOrigins.has(url.origin)) return url.toString();
      }
    }
    return this.createDownloadUrl(value, filename, expiresIn, privateObject);
  }

  async openPrivateReadStream(objectKey: string) {
    const key = String(objectKey || '').trim().replace(/^\/+/, '');
    if (!key || key.includes('..'))
      throw new HttpException('Invalid private file key', HttpStatus.BAD_REQUEST);
    if (!this.s3)
      throw new HttpException(
        'Object storage is not configured',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    const response = await this.s3.send(
      new GetObjectCommand({ Bucket: this.privateBucketName, Key: key }),
    );
    if (!response.Body)
      throw new HttpException('File is unavailable', HttpStatus.NOT_FOUND);
    return {
      body: response.Body as Readable,
      contentLength: Math.max(0, Number(response.ContentLength ?? 0)),
      contentType: String(response.ContentType || 'application/octet-stream'),
    };
  }

  async deletePrivateFile(objectKey: string) {
    const key = String(objectKey || '').trim().replace(/^\/+/, '');
    if (!key || key.includes('..'))
      throw new HttpException('Invalid private file key', HttpStatus.BAD_REQUEST);
    try {
      if (!this.s3) return true;
      await this.s3.send(
        new DeleteObjectCommand({ Bucket: this.privateBucketName, Key: key }),
      );
      return true;
    } catch (error) {
      this.logger.error(
        `Error deleting private file: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new HttpException(
        'Can not Delete File',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  // Cleanup is deliberately restricted to exact URLs in the configured public bucket.
  // Unlike objectKey(), it never guesses a bucket or trusts an arbitrary URL.
  cleanupPublicKey(reference: string) {
    if (!this.publicBaseUrl || typeof reference !== 'string') return null;
    const bases = [this.publicBaseUrl, this.endpointUrl && this.endpointUrl + '/' + encodeURIComponent(this.bucketName)].filter(Boolean);
    for (const base of bases) {
      if (!reference.startsWith(base + '/')) continue;
      const key = reference.slice(base.length + 1);
      if (/^[A-Za-z0-9_/-]+\.[A-Za-z0-9]+$/.test(key) && !key.includes('..') && !key.startsWith('/')) return key;
    }
    return null;
  }

  cleanupPublicAliases(key: string) {
    return [...new Set([key, this.publicUrl(key), this.endpointUrl + '/' + encodeURIComponent(this.bucketName) + '/' + key])];
  }

  async inspectCleanupPublicObject(reference: string) {
    const key = this.cleanupPublicKey(reference);
    if (!key || !this.s3) throw new Error('Public object storage is unavailable or the URL is not trusted');
    try {
      const result = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucketName, Key: key }), { abortSignal: AbortSignal.timeout(15000) });
      return { key, bytes: Number(result.ContentLength || 0), contentType: String(result.ContentType || ''), etag: String(result.ETag || '') };
    } catch (error) {
      const status = (error as any)?.$metadata?.httpStatusCode;
      if (status === 404 || (error as any)?.name === 'NotFound' || (error as any)?.name === 'NoSuchKey') return null;
      throw error;
    }
  }

  async deleteVerifiedLegacyThumbnail(reference: string, expectedEtag: string, expectedBytes: number) {
    const key = this.cleanupPublicKey(reference);
    if (!key || !/^thumb-\d{13}-\d{1,10}\.jpg$/.test(key) || !this.s3 || !expectedEtag || expectedBytes <= 0) throw new Error('Unsafe thumbnail deletion refused');
    const current = await this.inspectCleanupPublicObject(reference);
    if (!current) return;
    if (current.etag !== expectedEtag || current.bytes !== expectedBytes || current.contentType.toLowerCase() !== 'image/jpeg') throw new Error('Thumbnail changed since verification; deletion refused');
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucketName, Key: key }), { abortSignal: AbortSignal.timeout(15000) });
  }

  async deleteService(fileReference: string) {
    const fileName = this.objectKey(fileReference);
    if (!fileName) throw new HttpException('Invalid file name', HttpStatus.BAD_REQUEST);
    try {
      if (!this.s3) return true;
      await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucketName, Key: fileName }));
      return true;
    } catch (error) {
      this.logger.error(`Error deleting file: ${error instanceof Error ? error.message : String(error)}`);
      throw new HttpException('Can not Delete File', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  private objectKey(fileReference: string) {
    if (!fileReference || typeof fileReference !== 'string') return '';
    const trimmed = fileReference.trim();
    try {
      const url = new URL(trimmed);
      const publicPrefix = this.publicBaseUrl ? `${this.publicBaseUrl}/` : '';
      if (publicPrefix && trimmed.startsWith(publicPrefix)) {
        return decodeURIComponent(trimmed.slice(publicPrefix.length).split(/[?#]/)[0]);
      }
      const parts = url.pathname.split('/').filter(Boolean);
      const bucketIndex = parts.indexOf(this.bucketName);
      const keyParts = bucketIndex >= 0 ? parts.slice(bucketIndex + 1) : parts;
      return decodeURIComponent(keyParts.join('/'));
    } catch {
      const withoutQuery = trimmed.split(/[?#]/)[0].replace(/^\/+/, '');
      const bucketPrefix = `${this.bucketName}/`;
      const key = withoutQuery.startsWith(bucketPrefix) ? withoutQuery.slice(bucketPrefix.length) : withoutQuery;
      return decodeURIComponent(key);
    }
  }
}
