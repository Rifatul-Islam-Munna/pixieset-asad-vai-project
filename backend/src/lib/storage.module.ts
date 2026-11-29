import { Global, Module } from '@nestjs/common';
import { MinioService } from './minio.service';
import { ImagorService } from './imagor.service';

@Global()
@Module({ providers: [MinioService, ImagorService], exports: [MinioService, ImagorService] })
export class StorageModule {}
