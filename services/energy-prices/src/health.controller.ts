import { ApiTags } from '@nestjs/swagger';
import { Public } from './auth/public.decorator.js';
import { Controller, Get } from '@nestjs/common';

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
