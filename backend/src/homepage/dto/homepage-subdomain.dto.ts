import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateHomepageSubdomainDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @IsString()
  @MinLength(1)
  @MaxLength(63)
  slug: string;

  @IsOptional()
  @IsString()
  @Matches(/^(?:[0-9]{6,8})?$/, { message: "PIN must contain 6 to 8 digits" })
  pin?: string;
}

export class UpdateHomepageSubdomainDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(63)
  slug?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsString()
  @Matches(/^(?:[0-9]{6,8})?$/, { message: "PIN must contain 6 to 8 digits" })
  pin?: string;
}
