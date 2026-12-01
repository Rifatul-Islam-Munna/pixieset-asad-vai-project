import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class PinLoginDto {
  @IsString()
  @MaxLength(240)
  login: string;

  @IsString()
  @Matches(/^\d{6}$/)
  pin: string;
}

export class MagicLoginDto {
  @IsString()
  @MinLength(32)
  @MaxLength(256)
  token: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  @MaxLength(240)
  email: string;
}

export class VerifyPasswordResetOtpDto {
  @IsEmail()
  @MaxLength(240)
  email: string;

  @IsString()
  @Matches(/^\d{6}$/)
  otp: string;
}

export class CompletePasswordResetDto {
  @IsEmail()
  @MaxLength(240)
  email: string;

  @IsString()
  @Matches(/^\d{6}$/)
  otp: string;

  @IsString()
  @MinLength(8)
  @MaxLength(80)
  password: string;
}
