import { IsBoolean, IsInt, IsNotEmpty, IsString, Max, MaxLength, Min } from 'class-validator';

export class ExpiryReminderDto {
  @IsBoolean() enabled: boolean;
  @IsInt() @Min(3) @Max(30) daysBefore: number;
  @IsInt() @Min(1) @Max(25) batchSize: number;
  @IsString() @IsNotEmpty() @MaxLength(180) subject: string;
  @IsString() @IsNotEmpty() @MaxLength(180) heading: string;
  @IsString() @IsNotEmpty() @MaxLength(6000) message: string;
  @IsString() @IsNotEmpty() @MaxLength(100) buttonText: string;
  @IsString() @MaxLength(400) footerText: string;
}
