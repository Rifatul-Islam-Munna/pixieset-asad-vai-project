import {
  CompleteMultipartUploadCommand,
  type CreateBucketCommandInput,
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
import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createReadStream, createWriteStream } from 'fs';
import { unlink } from 'fs/promises';
import { randomUUID } from 'crypto';
import { extname, join } from 'path';
import { cwd } from 'process';
import { Readable } from 'stream';
import { finished, pipeline } from 'stream/promises';
import {
  resolveStorageProviderConfig,
  type StorageProvider,
} from './storage-provider.config';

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
  private publicAssetsS3?: S3Client;
  private bucketName = DEFAULT_BUCKET_NAME;
  private privateBucketName = `${DEFAULT_BUCKET_NAME}-private`;
  private endpointUrl = '';
  private publicBaseUrl = '';
  private isCloudflareR2 = false;
  private storageProvider: StorageProvider = 'r2';
  private storageRegion = 'auto';
  private publicAssetsBucketName = '';
  private publicAssetsBaseUrl = '';
  private publicCacheBaseUrl = '';
  private publicStorageBaseUrl = '';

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
    const explicitStoragePublicUrl =
      this.configService.get<string>('STORAGE_PUBLIC_URL')?.trim() || '';
    const legacyR2PublicUrl =
      this.configService.get<string>('R2_PUBLIC_URL')?.trim() || '';

    if (!connection || !accessKeyId || !secretAccessKey) {
      this.logger.error(
        'Object storage is not configured. Set STORAGE_S3_URL, STORAGE_ACCESS_KEY, and STORAGE_SECRET_KEY.',
      );
      return;
    }

    const providerSettings = resolveStorageProviderConfig({
      provider: this.configService.get<string>('STORAGE_PROVIDER'),
      endpoint: connection.endpoint,
      region:
        this.configService.get<string>('STORAGE_REGION')?.trim() ||
        this.configService.get<string>('MINIO_REGION')?.trim(),
      forcePathStyle:
        this.configService.get<string>('STORAGE_FORCE_PATH_STYLE') ??
        this.configService.get<string>('MINIO_FORCE_PATH_STYLE'),
    });
    const explicitPublicUrl =
      explicitStoragePublicUrl ||
      (providerSettings.provider === 'r2' ? legacyR2PublicUrl : '');
    const explicitResultPublicUrl =
      this.configService.get<string>('S3_RESULT_STORAGE_PUBLIC_URL')?.trim() || '';
    this.publicStorageBaseUrl =
      providerSettings.provider === 'bunny'
        ? explicitPublicUrl.replace(/\/+$/, '')
        : '';
    this.publicCacheBaseUrl =
      providerSettings.provider === 'bunny'
        ? explicitResultPublicUrl.replace(/\/+$/, '')
        : explicitPublicUrl.replace(/\/+$/, '');

    this.endpointUrl = connection.endpoint;
    this.storageProvider = providerSettings.provider;
    this.storageRegion = providerSettings.region;
    const connectionBucket = connection.bucket;
    const configuredPublicBucket =
      this.configService.get<string>('STORAGE_PUBLIC_BUCKET')?.trim() || '';
    const configuredPrivateBucket =
      this.configService.get<string>('STORAGE_PRIVATE_BUCKET')?.trim() || '';

    if (this.storageProvider === 'bunny') {
      // Bunny access keys are storage-zone names. STORAGE_PUBLIC_URL is
      // the optional public Pull Zone for original objects in this zone.
      // Enabling it makes originalObjectKey paths publicly retrievable.
      if (accessKeyId !== connectionBucket) {
        throw new Error(
          'For Bunny Storage, STORAGE_ACCESS_KEY must equal the zone name in STORAGE_S3_URL.',
        );
      }
      if (
        configuredPrivateBucket &&
        configuredPrivateBucket !== connectionBucket
      ) {
        throw new Error(
          'For Bunny Storage, STORAGE_PRIVATE_BUCKET must match the originals zone in STORAGE_S3_URL.',
        );
      }

      const publicAccessKey =
        this.configService.get<string>('STORAGE_PUBLIC_ACCESS_KEY')?.trim() ||
        '';
      const publicSecretKey =
        this.configService.get<string>('STORAGE_PUBLIC_SECRET_KEY')?.trim() ||
        '';
      // STORAGE_PUBLIC_URL alone enables direct public delivery of originals.
      // It does not require another storage-zone password. Processed Imagor
      // cache delivery uses S3_RESULT_STORAGE_PUBLIC_URL separately.
      // Ignore a leftover STORAGE_PUBLIC_BUCKET from an older R2/S3 config.
      // The optional second public-assets-zone feature is enabled only when
      // its zone credentials are explicitly supplied.
      const hasPublicAssetsConfig = Boolean(publicAccessKey || publicSecretKey);

      this.bucketName = connectionBucket;
      this.privateBucketName = connectionBucket;

      if (explicitPublicUrl) {
        const publicUrl = new URL(explicitPublicUrl);
        if (
          publicUrl.protocol !== 'https:' ||
          publicUrl.search ||
          publicUrl.hash ||
          publicUrl.host === new URL(connection.endpoint).host
        ) {
          throw new Error(
            'For Bunny, STORAGE_PUBLIC_URL must be the HTTPS Pull Zone/custom-domain URL attached to the originals zone, not the S3 API endpoint.',
          );
        }
      }

      if (hasPublicAssetsConfig) {
        if (
          !explicitPublicUrl ||
          !configuredPublicBucket ||
          !publicAccessKey ||
          !publicSecretKey
        ) {
          throw new Error(
            'Bunny public URLs require STORAGE_PUBLIC_URL, STORAGE_PUBLIC_BUCKET, STORAGE_PUBLIC_ACCESS_KEY, and STORAGE_PUBLIC_SECRET_KEY together.',
          );
        }
        if (configuredPublicBucket === connectionBucket) {
          throw new Error(
            'For Bunny, STORAGE_PUBLIC_BUCKET must be a separate zone from the private originals zone. Never attach a public Pull Zone to originals.',
          );
        }
        if (publicAccessKey !== configuredPublicBucket) {
          throw new Error(
            'For Bunny, STORAGE_PUBLIC_ACCESS_KEY must equal STORAGE_PUBLIC_BUCKET (the public-assets zone name).',
          );
        }
        const publicUrl = new URL(explicitPublicUrl);
        if (
          publicUrl.protocol !== 'https:' ||
          publicUrl.search ||
          publicUrl.hash
        ) {
          throw new Error(
            'STORAGE_PUBLIC_URL must be the HTTPS root URL of the dedicated Bunny Pull Zone, without query or hash.',
          );
        }
        this.publicAssetsBucketName = configuredPublicBucket;
        this.publicAssetsBaseUrl = explicitPublicUrl.replace(/\/+$/, '');
      }
    } else if (connectionBucket.toLowerCase().endsWith('-private')) {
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

    this.isCloudflareR2 = this.storageProvider === 'r2';
    this.publicBaseUrl =
      this.storageProvider === 'bunny'
        ? `${connection.endpoint}/${encodeURIComponent(this.bucketName)}`
        : explicitPublicUrl.replace(/\/+$/, '') ||
          `${connection.endpoint}/${encodeURIComponent(this.bucketName)}`;

    this.s3 = new S3Client({
      region: providerSettings.region,
      endpoint: this.endpointUrl,
      credentials: { accessKeyId, secretAccessKey },
      forcePathStyle: providerSettings.forcePathStyle,
      ...(providerSettings.requestChecksumCalculation
        ? {
            requestChecksumCalculation:
              providerSettings.requestChecksumCalculation,
          }
        : {}),
    });

    if (this.storageProvider === 'bunny') {
      // Bunny zones are created in the dashboard. Its S3 endpoint supplies
      // wildcard CORS and does not support CreateBucket, PutBucketCors or ACLs.
      if (this.publicAssetsBucketName) {
        const publicAccessKey = this.configService
          .get<string>('STORAGE_PUBLIC_ACCESS_KEY')!
          .trim();
        const publicSecretKey = this.configService
          .get<string>('STORAGE_PUBLIC_SECRET_KEY')!
          .trim();
        this.publicAssetsS3 = new S3Client({
          region: providerSettings.region,
          endpoint: this.endpointUrl,
          credentials: {
            accessKeyId: publicAccessKey,
            secretAccessKey: publicSecretKey,
          },
          forcePathStyle: providerSettings.forcePathStyle,
          requestChecksumCalculation: 'WHEN_REQUIRED',
        });
        this.logger.log(
          `Bunny public assets enabled: zone '${this.publicAssetsBucketName}' via '${this.publicAssetsBaseUrl}'. Originals remain private in '${this.privateBucketName}'.`,
        );
      } else {
        this.logger.log(
          `Bunny originals zone '${this.bucketName}' (${providerSettings.region}); permanent original URL delivery: ${this.publicStorageBaseUrl || 'disabled'}; processed cache Pull Zone: ${this.publicCacheBaseUrl || 'disabled; Imagor URLs remain active'}.`,
        );
      }
      return;
    }

    await this.createBucketIfNotExists(this.privateBucketName);
    await this.enablePrivateUploadCors(this.privateBucketName);

    if (this.isCloudflareR2) {
      this.logger.log(
        `Cloudflare R2 storage configured for bucket '${this.bucketName}'.`,
      );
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
      const input: CreateBucketCommandInput = { Bucket: bucketName };
      // AWS S3 requires LocationConstraint outside us-east-1. R2 and other
      // S3-compatible services keep their own bucket-creation semantics.
      if (
        this.storageProvider === 's3' &&
        this.endpointUrl.includes('.amazonaws.com') &&
        this.storageRegion !== 'us-east-1'
      ) {
        input.CreateBucketConfiguration = {
          LocationConstraint: this.storageRegion as NonNullable<
            CreateBucketCommandInput['CreateBucketConfiguration']
          >['LocationConstraint'],
        };
      }
      await this.s3.send(new CreateBucketCommand(input));
      this.logger.log(`Bucket '${bucketName}' created or already exists.`);
    } catch (error: any) {
      if (
        error?.name === 'BucketAlreadyOwnedByYou' ||
        error?.name === 'BucketAlreadyExists'
      ) {
        this.logger.log(`Bucket '${bucketName}' already exists.`);
      } else {
        this.logger.warn(
          `MinIO bucket creation failed: ${error?.message || error}`,
        );
      }
    }
  }

  async makeBucketPublic(bucketName: string) {
    if (!this.s3 || this.storageProvider === 'bunny') return;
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
      await this.s3.send(
        new PutBucketPolicyCommand({
          Bucket: bucketName,
          Policy: JSON.stringify(policy),
        }),
      );
    } catch (error: any) {
      this.logger.warn(
        `MinIO bucket policy failed: ${error?.message || error}`,
      );
    }
  }

  async enablePublicAssetCors(bucketName: string) {
    if (!this.s3 || this.storageProvider === 'bunny') return;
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
      this.logger.warn(
        `Object storage CORS setup failed: ${error?.message || error}`,
      );
    }
  }

  async enablePrivateUploadCors(bucketName: string) {
    if (!this.s3 || this.storageProvider === 'bunny') return;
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
                ExposeHeaders: [
                  'ETag',
                  'Content-Length',
                  'Content-Type',
                  'Content-Disposition',
                ],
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
    client: S3Client = this.s3!,
  ) {
    if (!client)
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
        await client.send(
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
      await this.putLocalFileWithRetry(this.bucketName, file.filename, file);
      return this.getPermanentPublicStorageUrl(file.filename) || this.publicUrl(file.filename);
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

  /**
   * Uploads a CMS/payment asset and returns a durable URL for persistence.
   * Browser signing happens only when constructing API responses.
   */
  async uploadPublicAsset(file: Express.Multer.File) {
    if (
      !this.isBunnyStorage() ||
      !this.publicAssetsS3 ||
      !this.publicAssetsBucketName
    ) {
      return this.uploadFile(file);
    }

    const objectKey = `public-assets/${file.filename}`;
    try {
      await this.putLocalFileWithRetry(
        this.publicAssetsBucketName,
        objectKey,
        file,
        this.publicAssetsS3,
      );
      return this.publicAssetUrl(objectKey);
    } catch (error) {
      this.logger.error(
        `Error uploading public Bunny asset: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new HttpException(
        'Failed to upload public asset',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  async uploadPrivateFile(file: Express.Multer.File, objectKey: string) {
    try {
      await this.putLocalFileWithRetry(this.privateBucketName, objectKey, file);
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
    if (!this.s3)
      throw new HttpException(
        'Object storage is not configured',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    const size = Math.max(0, Number(input.size));
    const type = String(input.type || '').toLowerCase();
    const isVideo = type.startsWith('video/');
    const isImage = type.startsWith('image/');
    if (!isImage && !isVideo)
      throw new HttpException(
        'Only image and video files are allowed',
        HttpStatus.BAD_REQUEST,
      );
    if (!size || size > (isVideo ? VIDEO_MAX_BYTES : IMAGE_MAX_BYTES)) {
      throw new HttpException(
        isVideo
          ? 'Each video must be 2 GB or smaller'
          : 'Each image must be 150 MB or smaller',
        HttpStatus.BAD_REQUEST,
      );
    }
    const extension = extname(String(input.name || ''))
      .toLowerCase()
      .replace(/[^.a-z0-9]/g, '')
      .slice(0, 12);
    const privateImage = isImage && options.privateImage === true;
    const scope = this.normalizeDirectScope(options.scope);
    const objectKey =
      `${privateImage ? 'private-direct' : 'direct'}/${userId}/` +
      `${scope ? `${scope}/` : ''}${randomUUID()}${extension}`;
    const bucket = privateImage ? this.privateBucketName : this.bucketName;
    const multipart = isVideo || size > 32 * 1024 * 1024;
    if (!multipart) {
      const uploadUrl = await getSignedUrl(
        this.s3,
        new PutObjectCommand({
          Bucket: bucket,
          Key: objectKey,
          ContentType: type,
        }),
        { expiresIn: 60 * 60 },
      );
      return {
        objectKey,
        strategy: 'single' as const,
        uploadUrl,
        expiresInSeconds: 60 * 60,
      };
    }
    const partSize =
      size < 256 * 1024 * 1024
        ? 8 * 1024 * 1024
        : size >= 1024 * 1024 * 1024
          ? 32 * 1024 * 1024
          : 16 * 1024 * 1024;
    const created = await this.s3.send(
      new CreateMultipartUploadCommand({
        Bucket: bucket,
        Key: objectKey,
        ContentType: type,
      }),
    );
    if (!created.UploadId)
      throw new HttpException(
        'Could not start multipart upload',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    const partCount = Math.ceil(size / partSize);
    const parts: { partNumber: number; url: string }[] = [];
    // Keep multipart URL signing bounded without changing part sizes or URLs.
    for (let offset = 0; offset < partCount; offset += 8) {
      parts.push(
        ...(await Promise.all(
          Array.from(
            { length: Math.min(8, partCount - offset) },
            async (_, index) => ({
              partNumber: offset + index + 1,
              url: await getSignedUrl(
                this.s3!,
                new UploadPartCommand({
                  Bucket: bucket,
                  Key: objectKey,
                  UploadId: created.UploadId,
                  PartNumber: offset + index + 1,
                }),
                { expiresIn: 60 * 60 },
              ),
            }),
          ),
        )),
      );
    }
    return {
      objectKey,
      strategy: 'multipart' as const,
      uploadId: created.UploadId,
      partSize,
      parts,
      expiresInSeconds: 60 * 60,
    };
  }

  async completeDirectMultipartUpload(
    userId: string,
    input: {
      objectKey: string;
      uploadId: string;
      parts: Array<{ partNumber: number; etag?: string }>;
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
    if (!input.uploadId || !Array.isArray(input.parts) || !input.parts.length)
      throw new HttpException(
        'Invalid multipart upload completion',
        HttpStatus.BAD_REQUEST,
      );

    // Read authoritative ETags from storage instead of requiring the browser
    // to expose ETag through CORS. This works consistently for R2, AWS S3 and
    // Bunny Storage.
    const requestedPartNumbers = input.parts
      .map((part) => Number(part.partNumber))
      .sort((a, b) => a - b);
    if (
      requestedPartNumbers.some(
        (number, index) =>
          !Number.isInteger(number) ||
          number < 1 ||
          number > 10_000 ||
          number !== index + 1,
      )
    ) {
      throw new HttpException(
        'Invalid multipart part sequence',
        HttpStatus.BAD_REQUEST,
      );
    }

    const uploadedParts = new Map<number, string>();
    let partNumberMarker: string | undefined;
    for (let page = 0; page < 10; page += 1) {
      const listed = await this.s3.send(
        new ListPartsCommand({
          Bucket: this.directBucket(objectKey),
          Key: objectKey,
          UploadId: input.uploadId,
          ...(partNumberMarker ? { PartNumberMarker: partNumberMarker } : {}),
        }),
      );
      for (const part of listed.Parts ?? []) {
        const number = Number(part.PartNumber);
        const etag = String(part.ETag ?? '');
        if (Number.isInteger(number) && number > 0 && etag) {
          uploadedParts.set(number, etag);
        }
      }
      if (!listed.IsTruncated) break;
      const nextMarker = String(listed.NextPartNumberMarker ?? '');
      if (!nextMarker || Number(nextMarker) <= Number(partNumberMarker ?? 0)) {
        throw new HttpException(
          'Could not verify uploaded multipart parts',
          HttpStatus.BAD_GATEWAY,
        );
      }
      partNumberMarker = nextMarker;
    }

    if (uploadedParts.size !== requestedPartNumbers.length) {
      throw new HttpException(
        'Some multipart parts are missing. Retry the upload.',
        HttpStatus.BAD_REQUEST,
      );
    }
    const completedParts = requestedPartNumbers.map((PartNumber) => {
      const ETag = uploadedParts.get(PartNumber);
      if (!ETag) {
        throw new HttpException(
          'A multipart part is missing. Retry the upload.',
          HttpStatus.BAD_REQUEST,
        );
      }
      return { PartNumber, ETag };
    });

    await this.s3.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.directBucket(objectKey),
        Key: objectKey,
        UploadId: input.uploadId,
        MultipartUpload: { Parts: completedParts },
      }),
    );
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
    const head = await this.s3.send(
      new HeadObjectCommand({
        Bucket: this.directBucket(objectKey),
        Key: objectKey,
      }),
    );
    const actualSize = Math.max(0, Number(head.ContentLength ?? 0));
    const expectedSize = Math.max(0, Number(input.size ?? 0));
    const contentType = String(
      head.ContentType || input.type || '',
    ).toLowerCase();
    const isVideo = contentType.startsWith('video/');
    const isImage = contentType.startsWith('image/');
    if (!isImage && !isVideo)
      throw new HttpException(
        'Only image and video files are allowed',
        HttpStatus.BAD_REQUEST,
      );
    if (
      !actualSize ||
      actualSize > (isVideo ? VIDEO_MAX_BYTES : IMAGE_MAX_BYTES) ||
      actualSize !== expectedSize
    ) {
      throw new HttpException(
        'Uploaded file size does not match',
        HttpStatus.BAD_REQUEST,
      );
    }
    return {
      objectKey,
      size: actualSize,
      type: contentType,
      url: objectKey.startsWith('private-direct/')
        ? ''
        : this.getPermanentPublicStorageUrl(objectKey) || this.publicUrl(objectKey),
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

  async downloadDirectUpload(
    userId: string,
    input: { objectKey: string; name: string; type: string; size: number },
  ) {
    const verified = await this.verifyDirectUpload(userId, input);
    const path = join(
      cwd(),
      'uploads',
      `direct-${randomUUID()}${extname(verified.name)}`,
    );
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
            body?.destroy(new Error('Object-storage download stalled'));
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
    if (!parts.length || parts.some((part) => !/^[a-zA-Z0-9_-]+$/.test(part))) {
      throw new HttpException(
        'Invalid direct upload scope',
        HttpStatus.BAD_REQUEST,
      );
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

  getStorageProvider(): StorageProvider {
    return this.storageProvider;
  }

  isBunnyStorage() {
    return this.storageProvider === 'bunny';
  }

  isPublicCacheDeliveryEnabled() {
    return Boolean(this.publicCacheBaseUrl);
  }

  getPublicCacheUrlRoot() {
    return this.publicCacheBaseUrl;
  }

  isPublicStorageDeliveryEnabled() {
    return this.isBunnyStorage() && Boolean(this.publicStorageBaseUrl);
  }

  getPublicStorageUrlRoot() {
    return this.publicStorageBaseUrl;
  }

  getPermanentPublicStorageUrl(objectKey: string) {
    if (!this.isPublicStorageDeliveryEnabled()) return '';
    const key = String(objectKey || '').trim().replace(/^\/+/, '');
    if (!key || key.includes('..') || key.includes('\\')) return '';
    return `${this.publicStorageBaseUrl}/${this.encodeObjectKey(key)}`;
  }

  getOriginalStorageUrl(objectKey: string) {
    const key = String(objectKey || '').trim().replace(/^\/+/, '');
    if (!key || key.includes('..') || key.includes('\\')) {
      throw new HttpException('Invalid original file key', HttpStatus.BAD_REQUEST);
    }
    if (key.startsWith('direct/')) {
      return this.getPermanentPublicStorageUrl(key) || this.publicUrl(key);
    }
    return this.getPermanentPublicStorageUrl(key) ||
      `${this.endpointUrl}/${encodeURIComponent(this.privateBucketName)}/${this.encodeObjectKey(key)}`;
  }

  async createBrowserOriginalUrl(objectKey: string) {
    const reference = this.getOriginalStorageUrl(objectKey);
    if (this.isPermanentPublicStorageUrl(reference) || objectKey.startsWith('direct/')) {
      return this.createBrowserAssetUrl(reference);
    }
    if (!this.s3) {
      throw new HttpException('Object storage is not configured', HttpStatus.SERVICE_UNAVAILABLE);
    }
    return getSignedUrl(this.s3, new GetObjectCommand({
      Bucket: this.privateBucketName, Key: objectKey,
    }), { expiresIn: 86400 });
  }

  getPermanentPublicStorageUrlFromReference(reference: string) {
    if (!this.isPublicStorageDeliveryEnabled()) return '';
    const value = String(reference || '').trim();
    if (!value) return '';
    try {
      const candidate = new URL(value);
      const publicRoot = new URL(this.publicStorageBaseUrl);
      if (candidate.origin === publicRoot.origin) {
        const prefix = `${publicRoot.pathname.replace(/\/+$/, '')}/`;
        if (!candidate.pathname.startsWith(prefix)) return '';
        const key = decodeURIComponent(candidate.pathname.slice(prefix.length));
        return this.getPermanentPublicStorageUrl(key);
      }

      const endpoint = new URL(this.endpointUrl);
      if (candidate.origin !== endpoint.origin) return '';
      const bucketPrefix = `/${encodeURIComponent(this.privateBucketName)}/`;
      if (!candidate.pathname.startsWith(bucketPrefix)) return '';
      const key = decodeURIComponent(candidate.pathname.slice(bucketPrefix.length));
      return this.getPermanentPublicStorageUrl(key);
    } catch {
      return '';
    }
  }

  isPermanentPublicStorageUrl(value: string) {
    if (!this.isPublicStorageDeliveryEnabled()) return false;
    try {
      const base = new URL(this.publicStorageBaseUrl);
      const candidate = new URL(String(value || '').trim());
      const basePath = base.pathname.endsWith('/')
        ? base.pathname.slice(0, -1)
        : base.pathname;
      return (
        candidate.protocol === 'https:' &&
        candidate.origin === base.origin &&
        !candidate.search &&
        !candidate.hash &&
        candidate.pathname.startsWith(`${basePath}/`)
      );
    } catch {
      return false;
    }
  }

  /**
   * Identifies legacy objects stored through this Bunny S3 endpoint. When
   * gallery rows are switched to permanent Imagor cache URLs, these previous
   * public JPEG/thumbnail objects are retained for cleanup on image deletion.
   */
  isBunnyStorageObjectUrl(value: string) {
    if (!this.isBunnyStorage()) return false;
    try {
      const candidate = new URL(String(value || '').trim());
      const endpoint = new URL(this.endpointUrl);
      if (candidate.origin !== endpoint.origin) return false;
      const prefixes = [...new Set([this.bucketName, this.privateBucketName])]
        .filter(Boolean)
        .map((bucket) => `/${encodeURIComponent(bucket)}/`);
      return prefixes.some((prefix) => candidate.pathname.startsWith(prefix));
    } catch {
      return false;
    }
  }

  /**
   * Checks that a warmed-result URL belongs to the configured public cache
   * Pull Zone. This is deliberately separate from the private originals S3
   * endpoint and prevents accidental direct delivery of original object URLs.
   */
  isPublicCacheUrl(value: string) {
    if (!this.publicCacheBaseUrl) return false;
    try {
      const base = new URL(this.publicCacheBaseUrl);
      const candidate = new URL(String(value || '').trim());
      const basePath = base.pathname.endsWith('/')
        ? base.pathname.slice(0, -1)
        : base.pathname;
      return (
        candidate.protocol === 'https:' &&
        candidate.origin === base.origin &&
        !candidate.search &&
        !candidate.hash &&
        candidate.pathname.startsWith(`${basePath}/`)
      );
    } catch {
      return false;
    }
  }

  private encodeObjectKey(objectKey: string) {
    return objectKey
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
  }

  private publicUrl(objectKey: string) {
    return `${this.publicBaseUrl}/${this.encodeObjectKey(objectKey)}`;
  }

  private publicAssetUrl(objectKey: string) {
    return `${this.publicAssetsBaseUrl}/${this.encodeObjectKey(objectKey)}`;
  }

  private publicAssetObjectKey(reference: string) {
    const value = String(reference || '').trim();
    const prefix = this.publicAssetsBaseUrl
      ? `${this.publicAssetsBaseUrl}/`
      : '';
    if (!prefix || !value.startsWith(prefix)) return '';
    try {
      return decodeURIComponent(value.slice(prefix.length).split(/[?#]/)[0]);
    } catch {
      return '';
    }
  }

  private configBoolean(key: string, fallback: boolean) {
    const raw = this.configService.get<string>(key);
    if (raw === undefined || raw === null || raw.trim() === '') return fallback;
    return ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
  }

  async openReadStream(fileReference: string) {
    const publicAssetKey = this.publicAssetObjectKey(fileReference);
    const fileName = publicAssetKey || this.objectKey(fileReference);
    if (!fileName)
      throw new HttpException('Invalid file name', HttpStatus.BAD_REQUEST);
    const client = publicAssetKey ? this.publicAssetsS3 : this.s3;
    const bucket = publicAssetKey
      ? this.publicAssetsBucketName
      : this.bucketName;
    if (!client)
      throw new HttpException(
        'Object storage is not configured',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    const response = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: fileName }),
    );
    if (!response.Body)
      throw new HttpException('File is unavailable', HttpStatus.NOT_FOUND);
    return {
      body: response.Body as Readable,
      contentLength: Math.max(0, Number(response.ContentLength ?? 0)),
      contentType: String(response.ContentType || 'application/octet-stream'),
    };
  }

  async createDownloadUrl(
    reference: string,
    filename: string,
    expiresIn: number,
    privateObject = false,
  ) {
    const publicAssetKey = !privateObject
      ? this.publicAssetObjectKey(reference)
      : '';
    if (!this.s3 && !this.publicAssetsS3)
      throw new HttpException(
        'Object storage is not configured',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    if (!Number.isFinite(expiresIn) || expiresIn < 1 || expiresIn > 86400) {
      throw new HttpException('Download link expired', HttpStatus.GONE);
    }
    if (!privateObject && /^https?:\/\//i.test(reference)) {
      const url = new URL(reference);
      if (
        ![
          this.endpointUrl,
          this.publicBaseUrl,
          this.publicAssetsBaseUrl,
          this.publicStorageBaseUrl,
        ].some((base) => base && url.origin === new URL(base).origin)
      ) {
        throw new HttpException(
          'This legacy photo must be moved to object storage before direct download',
          HttpStatus.BAD_REQUEST,
        );
      }
    }
    const key =
      publicAssetKey ||
      (privateObject
        ? String(reference || '')
            .trim()
            .replace(/^\/+/, '')
        : this.objectKey(reference));
    if (!key || key.includes('..') || reference.startsWith('/uploads/')) {
      throw new HttpException(
        'Photo is unavailable in object storage',
        HttpStatus.NOT_FOUND,
      );
    }
    const safeFilename = String(filename || 'photo')
      .replace(/[\r\n\x00-\x1f]/g, '')
      .slice(0, 220);
    const client = publicAssetKey ? this.publicAssetsS3 : this.s3;
    const bucket = publicAssetKey
      ? this.publicAssetsBucketName
      : privateObject
        ? this.privateBucketName
        : this.bucketName;
    if (!client)
      throw new HttpException(
        'Object storage is not configured',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    return getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename)}`,
        ResponseCacheControl: 'private, no-store',
      }),
      { expiresIn },
    );
  }

  /**
   * Returns a URL that the browser can fetch directly. Object-storage keys
   * become short-lived presigned URLs; legacy public URLs remain where they
   * already live, so photo bytes are never copied or migrated by the backend.
   */
  async createBrowserDownloadUrl(
    reference: string,
    filename: string,
    expiresIn: number,
    privateObject = false,
  ) {
    const value = String(reference || '').trim();
    if (!privateObject) {
      if (value.startsWith('/uploads/') || value.startsWith('uploads/')) {
        const apiBase = String(
          this.configService.get<string>('PUBLIC_API_URL') ||
            (this.configService.get<string>('NODE_ENV') === 'production'
              ? 'https://ai-photo-book-moment-backend.wrtsxa.easypanel.host'
              : `http://localhost:${this.configService.get<string>('PORT') || '4000'}`),
        )
          .trim()
          .replace(/\/+$/, '');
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
          )
            .trim()
            .replace(/\/$/, '');
          return new URL(url.pathname + url.search, `${apiBase}/`).toString();
        }
        const storageOrigins = new Set<string>();
        if (this.endpointUrl)
          storageOrigins.add(new URL(this.endpointUrl).origin);
        if (this.publicBaseUrl)
          storageOrigins.add(new URL(this.publicBaseUrl).origin);
        if (this.publicAssetsBaseUrl)
          storageOrigins.add(new URL(this.publicAssetsBaseUrl).origin);
        if (this.publicStorageBaseUrl)
          storageOrigins.add(new URL(this.publicStorageBaseUrl).origin);
        if (!storageOrigins.has(url.origin)) return url.toString();
      }
    }
    return this.createDownloadUrl(value, filename, expiresIn, privateObject);
  }

  /**
   * Uses the permanent original URL when configured; otherwise signs a private
   * Bunny reference for delivery. Persistence never depends on this signature.
   */
  async createBrowserAssetUrl(reference: string, expiresIn = 86400) {
    const value = String(reference || '').trim();
    if (!value || !this.isBunnyStorage()) return value;
    const permanentUrl = this.getPermanentPublicStorageUrlFromReference(value) ||
      (!/^https?:\/\//.test(value) ? this.getPermanentPublicStorageUrl(value) : '');
    if (permanentUrl) return permanentUrl;
    if (!this.s3)
      throw new HttpException(
        'Object storage is not configured',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    if (!Number.isFinite(expiresIn) || expiresIn < 1 || expiresIn > 86400) {
      throw new HttpException(
        'Asset URL expiry must be between 1 and 86400 seconds',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (value.startsWith('http://') || value.startsWith('https://')) {
      const url = new URL(value);
      if (url.origin !== this.endpointUrl) return value;
    }
    const key = this.objectKey(value);
    if (!key || key.includes('..')) {
      throw new HttpException(
        'Asset is unavailable in object storage',
        HttpStatus.NOT_FOUND,
      );
    }
    const bucket = key.startsWith('private-direct/')
      ? this.privateBucketName
      : this.bucketName;
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { expiresIn },
    );
  }

  /**
   * Refreshes storage URLs in API payloads. Imagor and external URLs are
   * untouched; only URLs belonging to the configured Bunny S3 endpoint are
   * replaced with fresh, inline presigned GET URLs.
   */
  async signBrowserAssetUrls<T>(value: T): Promise<T> {
    if (!this.isBunnyStorage() || value === null || value === undefined) {
      return value;
    }

    // Repeated image URL fields (url/thumbnail/responsive) share one signature
    // per API response instead of doing redundant signing work.
    const signedUrls = new Map<string, string>();
    const visit = async (item: unknown): Promise<unknown> => {
      if (typeof item === 'string') {
        if (!item.startsWith('http://') && !item.startsWith('https://'))
          return item;
        try {
          const url = new URL(item);
          if (url.origin !== this.endpointUrl) return item;
          const cached = signedUrls.get(item);
          if (cached) return cached;
          const signed = await this.createBrowserAssetUrl(item);
          signedUrls.set(item, signed);
          return signed;
        } catch {
          return item;
        }
      }
      if (Array.isArray(item)) {
        return Promise.all(item.map((child) => visit(child)));
      }
      if (
        item !== null &&
        typeof item === 'object' &&
        Object.getPrototypeOf(item) === Object.prototype
      ) {
        const entries = await Promise.all(
          Object.entries(item as Record<string, unknown>).map(
            async ([key, child]) => [key, await visit(child)] as const,
          ),
        );
        return Object.fromEntries(entries);
      }
      return item;
    };

    return (await visit(value)) as T;
  }

  async openPrivateReadStream(objectKey: string) {
    const key = String(objectKey || '')
      .trim()
      .replace(/^\/+/, '');
    if (!key || key.includes('..'))
      throw new HttpException(
        'Invalid private file key',
        HttpStatus.BAD_REQUEST,
      );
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
    const key = String(objectKey || '')
      .trim()
      .replace(/^\/+/, '');
    if (!key || key.includes('..'))
      throw new HttpException(
        'Invalid private file key',
        HttpStatus.BAD_REQUEST,
      );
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

  async deleteService(fileReference: string) {
    const publicAssetKey = this.publicAssetObjectKey(fileReference);
    const fileName = publicAssetKey || this.objectKey(fileReference);
    if (!fileName)
      throw new HttpException('Invalid file name', HttpStatus.BAD_REQUEST);
    try {
      const client = publicAssetKey ? this.publicAssetsS3 : this.s3;
      if (!client) return true;
      await client.send(
        new DeleteObjectCommand({
          Bucket: publicAssetKey
            ? this.publicAssetsBucketName
            : this.bucketName,
          Key: fileName,
        }),
      );
      return true;
    } catch (error) {
      this.logger.error(
        `Error deleting file: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw new HttpException(
        'Can not Delete File',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  private objectKey(fileReference: string) {
    if (!fileReference || typeof fileReference !== 'string') return '';
    const trimmed = fileReference.trim();
    try {
      const url = new URL(trimmed);
      const publicAssetKey = this.publicAssetObjectKey(trimmed);
      if (publicAssetKey) return publicAssetKey;
      const permanentPublicPrefix = this.publicStorageBaseUrl
        ? `${this.publicStorageBaseUrl}/`
        : '';
      if (permanentPublicPrefix && trimmed.startsWith(permanentPublicPrefix)) {
        return decodeURIComponent(
          trimmed.slice(permanentPublicPrefix.length).split(/[?#]/)[0],
        );
      }
      const publicPrefix = this.publicBaseUrl ? `${this.publicBaseUrl}/` : '';
      if (publicPrefix && trimmed.startsWith(publicPrefix)) {
        return decodeURIComponent(
          trimmed.slice(publicPrefix.length).split(/[?#]/)[0],
        );
      }
      const parts = url.pathname.split('/').filter(Boolean);
      const bucketIndex = parts.indexOf(this.bucketName);
      const keyParts = bucketIndex >= 0 ? parts.slice(bucketIndex + 1) : parts;
      return decodeURIComponent(keyParts.join('/'));
    } catch {
      const withoutQuery = trimmed.split(/[?#]/)[0].replace(/^\/+/, '');
      const bucketPrefix = `${this.bucketName}/`;
      const key = withoutQuery.startsWith(bucketPrefix)
        ? withoutQuery.slice(bucketPrefix.length)
        : withoutQuery;
      return decodeURIComponent(key);
    }
  }
}
