import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsMongoId, IsOptional } from 'class-validator';
export class AssignPriceSheetDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @IsMongoId({ each: true })
  collectionIds: string[];

  @IsOptional()
  @IsBoolean()
  activateStore?: boolean;
}
