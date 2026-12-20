import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { HOMEPAGE_PIN_ERROR, HOMEPAGE_PIN_OR_EMPTY_PATTERN } from '../homepage-pin';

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
  @Matches(HOMEPAGE_PIN_OR_EMPTY_PATTERN, { message: HOMEPAGE_PIN_ERROR })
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
  @Matches(HOMEPAGE_PIN_OR_EMPTY_PATTERN, { message: HOMEPAGE_PIN_ERROR })
  pin?: string;
}
