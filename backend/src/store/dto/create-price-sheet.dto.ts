import { IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, MaxLength } from 'class-validator';

export class CreatePriceSheetDto {
  @IsString()
  name: string;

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
}
