import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFiles,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiConsumes } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import { FilesInterceptor } from '@nestjs/platform-express';
import { existsSync, mkdirSync } from 'fs';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { cwd } from 'process';
import type { Response } from 'express';
import { AuthGuard, type ExpressRequest } from 'src/lib/auth.guard';
import { FaceSearchService } from 'src/face-search/face-search.service';
import { CollectionDownloadDeliveryService } from './collection-download-delivery.service';
import { CollectionsService } from './collections.service';
import { MobileOnlyGalleryGuard } from './mobile-only.guard';
import { CreateCollectionDto } from './dto/create-collection.dto';
import { UpdateCollectionDto } from './dto/update-collection.dto';

const uploadDir = join(cwd(), 'uploads');

const uploadOptions = {
  storage: diskStorage({
    destination: (_req, _file, cb) => {
      if (!existsSync(uploadDir)) mkdirSync(uploadDir, { recursive: true });
      cb(null, uploadDir);
    },
    filename: (_req, file, cb) => {
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
      cb(null, `${uniqueSuffix}${extname(file.originalname)}`);
    },
  }),
  limits: { fileSize: 150 * 1024 * 1024 },
};

@Controller('public/collections')
@UseGuards(MobileOnlyGalleryGuard)
export class PublicCollectionsController {
  constructor(
    private readonly collectionsService: CollectionsService,
    private readonly downloadDeliveryService: CollectionDownloadDeliveryService,
  ) {}

  @Get('download-deliveries/:token/manifest')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async downloadDeliveryManifest(
    @Param('token') token: string,
    @Query('offset') offset?: string,
    @Query('limit') limit?: string,
  ) {
    const data = await this.downloadDeliveryService.manifest(token, Number(offset || 0), Number(limit || 50));
    return { data };
  }

  // Native attachment response for Safari/Firefox, which cannot stream ZIPs
  // directly to a user-selected file with showSaveFilePicker.
  @Get('download-deliveries/:token/archive')
  async downloadDeliveryArchive(
    @Param('token') token: string,
    @Res() response: Response,
  ) {
    await this.downloadDeliveryService.downloadArchive(token, response);
  }

  @Get('download-deliveries/:token')
  async openDownloadDelivery(
    @Param('token') token: string,
    @Res() response: Response,
  ) {
    await this.downloadDeliveryService.download(token, response);
  }

  @Get('download-deliveries/:token/files/:imageId')
  async downloadDeliveryFile(
    @Param('token') token: string,
    @Param('imageId') imageId: string,
    @Res() response: Response,
  ) {
    const url = await this.downloadDeliveryService.fileLink(token, imageId);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.redirect(302, url);
  }

  @Get(':identifier')
  async findPublic(
    @Param('identifier') identifier: string,
    @Query('email') email?: string,
    @Query('pin') pin?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('siteSlug') siteSlug?: string,
    @Query('setId') setId?: string,
  ) {
    const data = await this.collectionsService.findPublic(
      identifier,
      email,
      pin,
      limit,
      offset,
      siteSlug,
      false,
      setId,
    );
    return { data };
  }

  @Post(':identifier/view')
  async recordView(
    @Param('identifier') identifier: string,
    @Body() body: { viewToken?: string; source?: string },
    @Query('siteSlug') siteSlug?: string,
  ) {
    const data = await this.collectionsService.recordPublicView(
      identifier,
      body,
      siteSlug,
    );
    return { message: 'Gallery view recorded', data };
  }

  @Get(':identifier/images')
  async findPublicImages(
    @Param('identifier') identifier: string,
    @Query('email') email?: string,
    @Query('pin') pin?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('siteSlug') siteSlug?: string,
    @Query('setId') setId?: string,
  ) {
    const data = await this.collectionsService.findPublicImages(
      identifier,
      email,
      pin,
      limit,
      offset,
      siteSlug,
      setId,
    );
    return { data };
  }

  @Post(':identifier/access-request')
  async requestAccess(
    @Param('identifier') identifier: string,
    @Body() body: { email?: string; reason?: string },
    @Query('siteSlug') siteSlug?: string,
  ) {
    const data = await this.collectionsService.requestPublicAccess(
      identifier,
      body,
      siteSlug,
    );
    return { message: 'Access request sent', data };
  }

  @Post(':identifier/email-registration')
  async recordEmailRegistration(
    @Param('identifier') identifier: string,
    @Body() body: { email?: string; marketingOptIn?: boolean; source?: string },
    @Query('siteSlug') siteSlug?: string,
  ) {
    const data = await this.collectionsService.recordPublicEmailRegistration(
      identifier,
      body,
      siteSlug,
    );
    return { message: 'Email registration saved', data };
  }

  @Post(':identifier/private-images/:imageId')
  async togglePrivateImage(
    @Param('identifier') identifier: string,
    @Param('imageId') imageId: string,
    @Body() body: { email?: string; requested?: boolean },
    @Query('siteSlug') siteSlug?: string,
  ) {
    const data = await this.collectionsService.togglePublicPrivateImage(
      identifier,
      imageId,
      body,
      siteSlug,
    );
    return {
      message: data.requested
        ? 'Private photo request sent'
        : 'Private photo request cancelled',
      data,
    };
  }

  @Post(':identifier/download-request')
  async requestDownloadDelivery(
    @Param('identifier') identifier: string,
    @Body()
    body: {
      email?: string;
      scope?: 'single' | 'set' | 'favorites' | 'all';
      setId?: string;
      imageIds?: string[];
      pin?: string;
      downloadPin?: string;
    },
    @Query('siteSlug') siteSlug?: string,
  ) {
    const data = await this.downloadDeliveryService.request(identifier, body, siteSlug);
    return { message: data.message, data };
  }

  @Post(':identifier/download-activity')
  async recordDownloadActivity(
    @Param('identifier') identifier: string,
    @Body()
    body: {
      email?: string;
      items?: Array<{
        imageId?: string;
        imageName?: string;
        imageUrl?: string;
      }>;
      downloadType?: 'single' | 'all';
    },
    @Query('siteSlug') siteSlug?: string,
  ) {
    const data = await this.collectionsService.recordPublicDownloadActivity(
      identifier,
      body,
      siteSlug,
    );
    return { message: 'Download activity saved', data };
  }

  @Post(':identifier/image-favorites/:imageId')
  async favoritePublicImage(
    @Param('identifier') identifier: string,
    @Param('imageId') imageId: string,
    @Body() body: { email?: string },
    @Query('siteSlug') siteSlug?: string,
  ) {
    const data = await this.collectionsService.togglePublicFavoriteImage(
      identifier,
      imageId,
      body,
      siteSlug,
    );
    return {
      message: data.favorited ? 'Photo favorited' : 'Photo unfavorited',
      data,
    };
  }

  @Post(':identifier/favorite-submission')
  async submitFavoriteSelection(
    @Param('identifier') identifier: string,
    @Body() body: { email?: string; imageIds?: string[] },
    @Query('siteSlug') siteSlug?: string,
  ) {
    const data = await this.collectionsService.submitPublicFavoriteSelection(identifier, body, siteSlug);
    return { message: data.sent ? 'Favorite selection sent to print shop' : 'Favorite selection could not be emailed', data };
  }
}

@Controller('internal/imagor-cache')
export class ImagorCacheWorkerController {
  constructor(
    private readonly collectionsService: CollectionsService,
    private readonly configService: ConfigService,
  ) {}

  private assertWorkerSecret(secret?: string) {
    const expected = String(
      this.configService.get<string>('IMAGOR_SECRET') || '',
    ).trim();
    if (!expected || String(secret || '').trim() !== expected) {
      throw new UnauthorizedException('Invalid Imagor worker secret');
    }
  }

  @Post('claim')
  async claim(
    @Headers('x-imagor-worker-secret') secret?: string,
  ) {
    this.assertWorkerSecret(secret);
    return {
      data: await this.collectionsService.claimImagorResultCacheJob(),
    };
  }

  @Post('complete/:imageId')
  async complete(
    @Param('imageId') imageId: string,
    @Headers('x-imagor-worker-secret') secret: string | undefined,
    @Body()
    body: {
      collectionId?: string;
      success?: boolean;
      keys?: Record<string, string>;
      urls?: Record<string, string>;
      error?: string;
    },
  ) {
    this.assertWorkerSecret(secret);
    return {
      data: await this.collectionsService.completeImagorResultCacheJob(
        imageId,
        body,
      ),
    };
  }

  @Post('delete/claim')
  async claimDelete(
    @Headers('x-imagor-worker-secret') secret?: string,
  ) {
    this.assertWorkerSecret(secret);
    return {
      data: await this.collectionsService.claimImagorResultCacheDeleteJob(),
    };
  }

  @Post('delete/complete/:jobId')
  async completeDelete(
    @Param('jobId') jobId: string,
    @Headers('x-imagor-worker-secret') secret: string | undefined,
    @Body() body: { success?: boolean; error?: string },
  ) {
    this.assertWorkerSecret(secret);
    return {
      data: await this.collectionsService.completeImagorResultCacheDeleteJob(
        jobId,
        body,
      ),
    };
  }
}

@Controller('collections')
@UseGuards(AuthGuard)
export class CollectionsController {
  constructor(
    private readonly collectionsService: CollectionsService,
    private readonly faceSearchService: FaceSearchService,
  ) {}

  @Post()
  async create(@Body() dto: CreateCollectionDto, @Req() req: ExpressRequest) {
    const data = await this.collectionsService.create(req.user.id, dto);
    return { message: 'Collection saved', data };
  }

  @Get()
  async findAll(@Req() req: ExpressRequest, @Query("thumbnails") thumbnails?: string) {
    const data = await this.collectionsService.findAll(req.user.id, thumbnails === "1");
    return { data };
  }

  @Get('dashboard-notifications')
  async dashboardNotifications(@Req() req: ExpressRequest) {
    return { data: await this.collectionsService.dashboardNotifications(req.user.id) };
  }

  @Get('dashboard-overview')
  async dashboardOverview(@Req() req: ExpressRequest) {
    return {
      data: await this.collectionsService.dashboardOverview(req.user.id),
    };
  }

  @Get('images')
  async findAllImages(@Req() req: ExpressRequest) {
    const data = await this.collectionsService.findAllImages(req.user.id);
    return { data };
  }

  @Get('favorites')
  async favorites(@Req() req: ExpressRequest) {
    const data = await this.collectionsService.listFavoriteCollections(
      req.user.id,
    );
    return { data };
  }

  @Get('image-favorites')
  async imageFavorites(@Req() req: ExpressRequest) {
    const data = await this.collectionsService.listFavoriteImages(req.user.id);
    return { data };
  }

  @Get('marketing-contacts')
  async marketingContacts(@Req() req: ExpressRequest) {
    const data = await this.collectionsService.listMarketingContacts(
      req.user.id,
    );
    return { data };
  }

  @Get('client-contacts')
  async clientContacts(@Req() req: ExpressRequest) {
    const data = await this.collectionsService.listClientContacts(req.user.id);
    return { data };
  }

  @Post('marketing-contacts')
  async addMarketingContacts(
    @Req() req: ExpressRequest,
    @Body()
    body: {
      email?: string;
      category?: string;
      contacts?: { email?: string; category?: string }[];
    },
  ) {
    const data = await this.collectionsService.addMarketingContacts(
      req.user.id,
      body,
    );
    return { data, message: 'Marketing contacts added' };
  }

  @Get(':id/face-reindex-status')
  @Header('Cache-Control', 'private, no-store')
  async faceReindexStatus(@Param('id') id: string, @Req() req: ExpressRequest) {
    return { data: await this.faceSearchService.getCollectionFaceReindexStatus(req.user.id, id) };
  }

  @Post(':id/reindex-faces')
  async reindexFaces(
    @Param('id') id: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.faceSearchService.requestCollectionFaceReindex(
      req.user.id,
      id,
    );
    return {
      message: 'Face re-index queued. Progress updates automatically.',
      data,
    };
  }

  @Get(':id/activity')
  async collectionActivity(
    @Param('id') id: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.getCollectionActivity(
      req.user.id,
      id,
    );
    return { data };
  }

  @Delete(':id/activity/favorites/:favoriteUserId')
  async deleteFavoriteInfo(
    @Param('id') id: string,
    @Param('favoriteUserId') favoriteUserId: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.deleteFavoriteInfo(
      req.user.id,
      id,
      favoriteUserId,
    );
    return { message: 'Favorite info deleted', data };
  }

  @Delete(':id/activity/favorites/:favoriteUserId/images/:imageId')
  async deleteFavoriteImageInfo(
    @Param('id') id: string,
    @Param('favoriteUserId') favoriteUserId: string,
    @Param('imageId') imageId: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.deleteFavoriteImageInfo(
      req.user.id,
      id,
      favoriteUserId,
      imageId,
    );
    return { message: 'Favorite image deleted', data };
  }

  @Patch(':id/activity/private-photos/:privatePhotoId')
  async updatePrivatePhotoRequest(
    @Param('id') id: string,
    @Param('privatePhotoId') privatePhotoId: string,
    @Body('status') status: 'pending' | 'approved' | 'declined',
    @Req() req: ExpressRequest,
  ) {
    const nextStatus = ['pending', 'approved', 'declined'].includes(status)
      ? status
      : 'pending';
    const data = await this.collectionsService.updatePrivatePhotoRequest(
      req.user.id,
      id,
      privatePhotoId,
      nextStatus,
    );
    return {
      message:
        nextStatus === 'approved'
          ? 'Private photo approved'
          : nextStatus === 'declined'
            ? 'Private photo declined'
            : 'Private photo request updated',
      data,
    };
  }

  @Delete(':id/activity/private-photos/:privatePhotoId')
  async deletePrivatePhotoRequest(
    @Param('id') id: string,
    @Param('privatePhotoId') privatePhotoId: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.deletePrivatePhotoRequest(
      req.user.id,
      id,
      privatePhotoId,
    );
    return { message: 'Private photo made public', data };
  }

  @Post(':id/activity/favorites/:favoriteUserId/copy-to-set')
  async copyFavoriteListToSet(
    @Param('id') id: string,
    @Param('favoriteUserId') favoriteUserId: string,
    @Body('name') name: string | undefined,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.copyFavoriteListToSet(
      req.user.id,
      id,
      favoriteUserId,
      name,
    );
    return { message: 'Favorite list copied to set', data };
  }

  @Post(':id/activity/favorites/:favoriteUserId/copy-to-collection')
  async copyFavoriteListToCollection(
    @Param('id') id: string,
    @Param('favoriteUserId') favoriteUserId: string,
    @Body('name') name: string | undefined,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.copyFavoriteListToCollection(
      req.user.id,
      id,
      favoriteUserId,
      name,
    );
    return { message: 'Favorite list copied to collection', data };
  }

  @Post('favorites/:identifier')
  async favorite(
    @Param('identifier') identifier: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.toggleFavoriteCollection(
      req.user.id,
      identifier,
    );
    return {
      message: data.favorited
        ? 'Collection favorited'
        : 'Collection unfavorited',
      data,
    };
  }

  @Post('image-favorites/:imageId')
  async favoriteImage(
    @Param('imageId') imageId: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.toggleFavoriteImage(
      req.user.id,
      imageId,
    );
    return {
      message: data.favorited ? 'Photo favorited' : 'Photo unfavorited',
      data,
    };
  }

  @Get(':id')
  async findOne(
    @Param('id') id: string,
    @Req() req: ExpressRequest,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('compact') compact?: string,
  ) {
    const data = await this.collectionsService.findOne(
      req.user.id,
      id,
      limit,
      offset,
      compact === "1",
    );
    return { data };
  }

  @Get(':id/mobile-key')
  async mobileKey(@Param('id') id: string, @Req() req: ExpressRequest) {
    const data = await this.collectionsService.getMobileGalleryKey(
      req.user.id,
      id,
    );
    return { data };
  }

  @Get(':id/owner-preview')
  @Header('Cache-Control', 'private, no-store')
  async ownerPreview(
    @Param('id') id: string,
    @Req() req: ExpressRequest,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('setId') setId?: string,
  ) {
    const data = await this.collectionsService.findOwnerPreview(
      req.user.id,
      id,
      limit,
      offset,
      setId,
    );
    return { data };
  }

  @Get(':id/images')
  async findImages(
    @Param('id') id: string,
    @Req() req: ExpressRequest,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('setId') setId?: string,
  ) {
    const data = await this.collectionsService.findImages(
      req.user.id,
      id,
      limit,
      offset,
      setId,
    );
    return { data };
  }

  @Get(':id/images/:imageId/original-download')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async ownerOriginalDownload(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Req() req: ExpressRequest,
  ) {
    return { data: await this.collectionsService.ownerOriginalDownload(req.user.id, id, imageId) };
  }

  @Get(':id/images/:imageId/metadata')
  async findImageMetadata(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.findImageMetadata(
      req.user.id,
      id,
      imageId,
    );
    return { data };
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateCollectionDto,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.update(req.user.id, id, dto);
    return { message: 'Collection updated', data };
  }

  @Post(':id/duplicate')
  async duplicate(@Param('id') id: string, @Req() req: ExpressRequest) {
    const data = await this.collectionsService.duplicate(req.user.id, id);
    return { message: 'Collection duplicated', data };
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Req() req: ExpressRequest) {
    const data = await this.collectionsService.remove(req.user.id, id);
    return { message: 'Collection deleted', data };
  }

  @Post(':id/sets')
  async addSet(
    @Param('id') id: string,
    @Body('name') name: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.addSet(req.user.id, id, name);
    return { message: 'Set saved', data };
  }

  @Patch(':id/sets/reorder')
  async reorderSets(
    @Param('id') id: string,
    @Body('setIds') setIds: string[],
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.reorderSets(req.user.id, id, setIds);
    return { message: 'Set order saved', data };
  }

  @Patch(':id/sets/:setId')
  async renameSet(
    @Param('id') id: string,
    @Param('setId') setId: string,
    @Body('name') name: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.renameSet(req.user.id, id, setId, name);
    return { message: 'Set renamed', data };
  }

  @Delete(':id/sets/:setId')
  async deleteSet(
    @Param('id') id: string,
    @Param('setId') setId: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.deleteSet(req.user.id, id, setId);
    return { message: 'Set deleted', data };
  }

  @Post(':id/images')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 100, uploadOptions))
  async uploadImages(
    @Param('id') id: string,
    @Body('setId') setId: string | undefined,
    @Body('watermarkId') watermarkId: string | undefined,
    @UploadedFiles() files: Express.Multer.File[],
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.uploadImages(
      req.user.id,
      id,
      files,
      setId,
      watermarkId,
    );
    return { message: 'Images uploaded', data };
  }

  @Post(':id/images/direct-upload')
  async createDirectUploads(
    @Param('id') id: string,
    @Body('files')
    files: Array<{
      name: string;
      type: string;
      size: number;
      durationSeconds?: number;
      width?: number;
      height?: number;
    }>,
    @Body('setId') setId: string | undefined,
    @Body('watermarkId') watermarkId: string | undefined,
    @Body('replaceImageId') replaceImageId: string | undefined,
    @Req() req: ExpressRequest,
  ) {
    return {
      data: await this.collectionsService.createDirectUploads(
        req.user.id,
        id,
        files,
        setId,
        watermarkId,
        replaceImageId,
      ),
    };
  }

  @Post(':id/images/direct-upload/complete')
  async completeDirectUploads(
    @Param('id') id: string,
    @Body()
    body: {
      files: Array<{
        objectKey: string;
        name: string;
        type: string;
        size: number;
        durationSeconds?: number;
        width?: number;
        height?: number;
        uploadId?: string;
        parts?: Array<{ partNumber: number; etag: string }>;
      }>;
      setId?: string;
      watermarkId?: string;
      replaceImageId?: string;
    },
    @Req() req: ExpressRequest,
  ) {
    const result = await this.collectionsService.completeDirectUploads(
      req.user.id,
      id,
      body.files,
      body.setId,
      body.watermarkId,
      body.replaceImageId,
    );
    return {
      message:
        result.queued > 0
          ? 'Upload complete. Image processing continues in background.'
          : 'Upload complete.',
      data: result.items,
      queued: result.queued,
    };
  }

  @Get(':id/images/direct-upload/status')
  async directUploadProcessingStatus(
    @Param('id') id: string,
    @Req() req: ExpressRequest,
  ) {
    return {
      data: await this.collectionsService.getDirectUploadProcessingStatus(
        req.user.id,
        id,
      ),
    };
  }

  @Patch(':id/images/reorder')
  async reorderImages(
    @Param('id') id: string,
    @Body('imageIds') imageIds: string[],
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.reorderImages(
      req.user.id,
      id,
      imageIds,
    );
    return { message: 'Images reordered', data };
  }

  @Post(':id/images/delete')
  async removeImages(
    @Param('id') id: string,
    @Body('imageIds') imageIds: string[],
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.removeImages(
      req.user.id,
      id,
      imageIds,
    );
    return {
      message:
        data.deleted === 1
          ? 'Image removed. Storage cleanup continues in background.'
          : `${data.deleted} images removed. Storage cleanup continues in background.`,
      data,
    };
  }

  @Post(':id/images/move')
  async moveImages(
    @Param('id') id: string,
    @Body()
    body: {
      imageIds: string[];
      targetCollectionId: string;
      targetSetId?: string;
    },
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.moveImages(
      req.user.id,
      id,
      body.imageIds,
      body.targetCollectionId,
      body.targetSetId,
    );
    return {
      message:
        data.moved === 1
          ? 'Image moved'
          : `${data.moved} images moved`,
      data,
    };
  }

  @Delete(':id/images/:imageId')
  async removeImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.removeImage(
      req.user.id,
      id,
      imageId,
    );
    return { message: 'Image deleted', data };
  }

  @Patch(':id/images/:imageId')
  async updateImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Body()
    dto: { originalName?: string; setId?: string; watermarkId?: string },
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.updateImage(
      req.user.id,
      id,
      imageId,
      dto,
    );
    return { message: 'Image updated', data };
  }

  @Post(':id/images/:imageId/copy-move')
  async copyMoveImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Body()
    dto: {
      mode?: 'copy' | 'move';
      targetCollectionId?: string;
      targetSetId?: string;
    },
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.copyMoveImage(
      req.user.id,
      id,
      imageId,
      dto,
    );
    return {
      message: dto.mode === 'move' ? 'Image moved' : 'Image copied',
      data,
    };
  }

  @Patch(':id/images/:imageId/star')
  async starImage(
    @Param('id') id: string,
    @Param('imageId') imageId: string,
    @Body('starred') starred: boolean,
    @Req() req: ExpressRequest,
  ) {
    const data = await this.collectionsService.starImage(
      req.user.id,
      id,
      imageId,
      starred,
    );
    return { message: 'Image updated', data };
  }
}
