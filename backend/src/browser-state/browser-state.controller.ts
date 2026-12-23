import { Body, Controller, Get, Header, Headers, Put, Query } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { BrowserStateService } from './browser-state.service';

@Controller('browser-state')
export class BrowserStateController {
  constructor(private readonly state: BrowserStateService, private readonly jwt: JwtService, private readonly config: ConfigService) {}

  private async actor(token?: string) {
    if (!token) return '';
    try {
      const user = await this.jwt.verifyAsync<{ id?: string; role?: string }>(token, { secret: this.config.get<string>('ACCESS_TOKEN') ?? 'dev-secret' });
      return typeof user.id === 'string' && user.role ? user.id : '';
    } catch { return ''; }
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async read(@Headers('x-browser-session') token: string, @Headers('x-browser-origin') origin: string, @Headers('access_token') accessToken?: string, @Query('key') key?: string, @Query('area') area?: string) {
    return { data: await this.state.read(this.state.identity(token, origin), await this.actor(accessToken), key, area) };
  }

  @Put()
  @Header('Cache-Control', 'private, no-store')
  async write(@Headers('x-browser-session') token: string, @Headers('x-browser-origin') origin: string, @Body() body: { changes?: unknown }, @Headers('access_token') accessToken?: string) {
    return { data: await this.state.write(this.state.identity(token, origin), body?.changes, await this.actor(accessToken)) };
  }
}
