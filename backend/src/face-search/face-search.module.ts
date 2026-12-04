import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Collection, CollectionSchema } from 'src/collections/entities/collection.entity';
import { CollectionImage, CollectionImageSchema } from 'src/collections/entities/collection-image.entity';
import { User, UserSchema } from 'src/user/entities/user.entity';
import { FaceIdentity, FaceIdentitySchema } from './entities/face-identity.entity';
import { FacePerson, FacePersonSchema } from './entities/face-person.entity';
import { FaceSearchController, FaceIdentityController } from './face-search.controller';
import { FaceSearchService } from './face-search.service';
import { ImagorService } from 'src/lib/imagor.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Collection.name, schema: CollectionSchema },
      { name: CollectionImage.name, schema: CollectionImageSchema },
      { name: FaceIdentity.name, schema: FaceIdentitySchema },
      { name: FacePerson.name, schema: FacePersonSchema },
      { name: 'FacePersonFaceLiVTv2M', schema: FacePersonSchema.clone(), collection: 'facepersons_facelivtv2_m_v1' },
      { name: 'FaceIdentityFaceLiVTv2M', schema: FaceIdentitySchema.clone(), collection: 'faceidentities_facelivtv2_m_v1' },
      { name: 'FacePersonFaceLiVTv2MInt8', schema: FacePersonSchema.clone(), collection: 'facepersons_facelivtv2_m_int8_v1' },
      { name: 'FaceIdentityFaceLiVTv2MInt8', schema: FaceIdentitySchema.clone(), collection: 'faceidentities_facelivtv2_m_int8_v1' },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [FaceSearchController, FaceIdentityController],
  providers: [FaceSearchService],
  exports: [FaceSearchService],
})
export class FaceSearchModule {}
