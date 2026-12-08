import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Body, Controller, Get, Post } from '@nestjs/common';
import type { AuthResponseDto, AuthUserDto } from '@energy/shared-types';
import { AuthService } from './auth.service.js';
import { CurrentUser } from './current-user.decorator.js';
import { CredentialsDto } from './dto/credentials.dto.js';
import { Public } from './public.decorator.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  register(@Body() dto: CredentialsDto): Promise<AuthResponseDto> {
    return this.auth.register(dto.email, dto.password);
  }

  @Public()
  @Post('login')
  login(@Body() dto: CredentialsDto): Promise<AuthResponseDto> {
    return this.auth.login(dto.email, dto.password);
  }

  @Public()
  @Post('demo')
  demo(): Promise<AuthResponseDto> {
    return this.auth.demo();
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUserDto): Promise<AuthUserDto> {
    return this.auth.me(user.id);
  }
}
