import { Body, Controller, Delete, Get, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { AuthGuard, type ExpressRequest } from 'src/lib/auth.guard';
import { CreateUserDto } from './dto/create-user.dto';
import { FindOneTokenDto, LoginDto, OtpstringDto } from './dto/update-user.dto';
import { UserService } from './user.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import {
  CompletePasswordResetDto,
  ForgotPasswordDto,
  MagicLoginDto,
  PinLoginDto,
  VerifyPasswordResetOtpDto,
} from './dto/passwordless-login.dto';

@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Post()
  create(@Body() dto: CreateUserDto) {
    return this.userService.create(dto);
  }

  @Post('login-user')
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.userService.loginUser(dto, this.loginContext(req));
  }

  @Post('verify-otp')
  verifyOtp(@Body() dto: OtpstringDto) {
    return this.userService.verifyOtp(dto.otp);
  }

  @Post('login-with-pin')
  loginWithPin(@Body() dto: PinLoginDto, @Req() req: Request) {
    return this.userService.loginWithPin(dto.login, dto.pin, this.loginContext(req));
  }

  @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.userService.requestPasswordlessAccess(dto.email);
  }

  @Post('password-reset/request')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  requestPasswordReset(@Body() dto: ForgotPasswordDto) {
    return this.userService.requestPasswordResetOtp(dto.email);
  }

  @Post('password-reset/verify')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  verifyPasswordResetOtp(@Body() dto: VerifyPasswordResetOtpDto) {
    return this.userService.verifyPasswordResetOtp(dto.email, dto.otp);
  }

  @Post('password-reset/complete')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  completePasswordReset(@Body() dto: CompletePasswordResetDto) {
    return this.userService.applyCredentialReset(dto.email, dto.otp, dto.password);
  }

  @Post('login-with-link')
  loginWithLink(@Body() dto: MagicLoginDto, @Req() req: Request) {
    return this.userService.loginWithMagicLink(dto.token, this.loginContext(req));
  }

  @Post('login-user-with-google')
  loginWithGoogle(@Body() dto: FindOneTokenDto, @Req() req: Request) {
    return this.userService.loginWithGoogle(dto.id, this.loginContext(req));
  }

  @Get('get-my-profile')
  @UseGuards(AuthGuard)
  getMyProfile(@Req() req: ExpressRequest, @Query("refreshStorage") refreshStorage?: string) {
    return this.userService.findProfile(req.user.id, refreshStorage !== "0");
  }

  @Get('username-availability')
  @UseGuards(AuthGuard)
  usernameAvailability(@Req() req: ExpressRequest, @Query('username') username: string) {
    return this.userService.usernameAvailability(username, req.user.id);
  }

  @Patch('profile')
  @UseGuards(AuthGuard)
  updateProfile(@Req() req: ExpressRequest, @Body() dto: UpdateProfileDto) {
    return this.userService.updateProfile(req.user.id, dto);
  }

  @Delete('account')
  @UseGuards(AuthGuard)
  deleteAccount(@Req() req: ExpressRequest, @Body() body: { confirmation?: string }) {
    return this.userService.deleteOwnAccount(req.user.id, body?.confirmation);
  }

  private loginContext(req: Request) {
    const cfIp = req.header('cf-connecting-ip');
    const realIp = req.header('x-real-ip');
    const forwarded = req.header('x-forwarded-for')?.split(',')[0]?.trim();
    const country = req.header('cf-ipcountry')?.trim();
    const region = req.header('cf-region')?.trim();
    const city = req.header('cf-city')?.trim();
    return {
      ipAddress: cfIp || realIp || forwarded || req.ip,
      userAgent: req.header('user-agent')?.slice(0, 500),
      location: [city, region, country].filter(Boolean).join(', ') || undefined,
    };
  }
}
