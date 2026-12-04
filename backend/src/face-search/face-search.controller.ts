import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AuthGuard, type ExpressRequest } from 'src/lib/auth.guard';
import { FaceSearchService } from './face-search.service';

@Controller('public/face-search')
export class FaceSearchController {
  constructor(private readonly faceSearchService: FaceSearchService) {}

  @Get(':collectionId/progress')
  @Header('Cache-Control', 'private, no-store, max-age=0')
  async progress(@Param('collectionId') collectionId: string) {
    return { data: await this.faceSearchService.getPublicFaceIndexProgress(collectionId) };
  }

  @Get(':collectionId/faces')
  @Header('Cache-Control', 'private, no-store')
  async faces(@Param('collectionId') collectionId: string, @Query('cursor') cursor?: string) {
    const data = await this.faceSearchService.listCollectionFaces(collectionId, cursor);
    return { data };
  }

  @Get(':collectionId/faces/:faceId/count')
  @Header('Cache-Control', 'private, no-store')
  async faceCount(@Param('collectionId') collectionId: string, @Param('faceId') faceId: string, @Query('reference') reference: string) {
    return { data: await this.faceSearchService.countCollectionByFaceId(collectionId, faceId, reference) };
  }

  @Get(':collectionId/faces/:faceId')
  @Header('Cache-Control', 'private, no-store')
  async face(@Param('collectionId') collectionId: string, @Param('faceId') faceId: string, @Query('reference') reference?: string) {
    const data = await this.faceSearchService.searchCollectionByFaceId(collectionId, faceId, reference);
    return { data };
  }

  @Post(':collectionId')
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(FileInterceptor('file', {
    storage: memoryStorage(),
    limits: { fileSize: 1024 * 1024 * 40 },
  }))
  async search(
    @Param('collectionId') collectionId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const data = await this.faceSearchService.searchCollection(collectionId, file);
    return { data };
  }
}

@Controller('face-identities')
@UseGuards(AuthGuard)
export class FaceIdentityController {
  constructor(private readonly faceSearchService: FaceSearchService) {}

  @Get()
  async list(
    @Req() req: ExpressRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return {
      data: await this.faceSearchService.listUserFaceIdentities(req.user.id, {
        page: Number(page),
        limit: Number(limit),
        search,
      }),
    };
  }

  @Patch(':identityKey')
  async rename(
    @Param('identityKey') identityKey: string,
    @Body() body: { name?: string },
    @Req() req: ExpressRequest,
  ) {
    const data = await this.faceSearchService.renameUserFaceIdentity(
      req.user.id,
      identityKey,
      body?.name,
    );
    return { message: 'Face identity updated', data };
  }
}
