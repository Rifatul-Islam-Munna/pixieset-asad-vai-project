import { IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdatePriceSheetDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  coverImage?: string;

  @IsBoolean()
  @IsOptional()
  isDefault?: boolean;

  @IsArray()
  @IsOptional()
  collectionIds?: string[];

  @IsNumber()
  @IsOptional()
  minimumOrderAmount?: number;

  @IsIn(['self-fulfilled', 'auto'])
  @IsOptional()
  fulfillment?: 'self-fulfilled' | 'auto';

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  freePrintSizes?: string[];

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  freePrintPapers?: string[];
}
