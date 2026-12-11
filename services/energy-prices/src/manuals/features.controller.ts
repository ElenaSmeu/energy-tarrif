import { Controller, Get, Inject } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUserDto, FeaturesDto } from '@energy/shared-types';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { AiAccessService } from './ai-access.service.js';
import { FILE_STORE, type FileStore } from './ports.js';

@ApiTags('manuals')
@ApiBearerAuth()
@Controller('features')
export class FeaturesController {
  constructor(
    private readonly access: AiAccessService,
    @Inject(FILE_STORE) private readonly files: FileStore,
  ) {}

  @Get()
  features(@CurrentUser() user: AuthUserDto): FeaturesDto {
    return {
      ai: this.access.configured(),
      aiAllowed: this.access.allowed(user),
      uploadMode: this.files.mode,
    };
  }
}
