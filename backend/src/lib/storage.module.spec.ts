import { Injectable, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { StorageModule } from './storage.module';
import { MinioService } from './minio.service';
import { ImagorService } from './imagor.service';

@Injectable()
class FirstConsumer {
  constructor(readonly storage: MinioService, readonly imagor: ImagorService) {}
}
@Injectable()
class SecondConsumer {
  constructor(readonly storage: MinioService, readonly imagor: ImagorService) {}
}
@Module({ providers: [FirstConsumer] })
class FirstFeature {}
@Module({ providers: [SecondConsumer] })
class SecondFeature {}

describe('StorageModule', () => {
  it('uses one S3 and Imagor provider across feature modules', async () => {
    const init = jest.spyOn(MinioService.prototype, 'onModuleInit').mockResolvedValue(undefined);
    const module = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }), StorageModule, FirstFeature, SecondFeature],
    }).compile();
    try {
      await module.init();
      const first = module.get(FirstConsumer);
      const second = module.get(SecondConsumer);
      expect(first.storage).toBe(second.storage);
      expect(first.imagor).toBe(second.imagor);
      expect(init).toHaveBeenCalledTimes(1);
    } finally {
      await module.close();
      init.mockRestore();
    }
  });
});
