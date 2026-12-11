import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type {
  ApplianceDto,
  ApplianceProgramDto,
  AuthUserDto,
  ProgramCostDto,
} from '@energy/shared-types';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { CostsQuery } from './dto/costs.query.js';
import { UpdateProgramDto } from './dto/update-program.dto.js';
import { ProgramsService } from './programs.service.js';

@ApiTags('manuals')
@ApiBearerAuth()
@Controller('appliances/:id/programs')
export class ProgramsController {
  constructor(private readonly programs: ProgramsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
  ): Promise<ApplianceProgramDto[]> {
    return this.programs.list(user.id, id);
  }

  // Literal path before any `:programId` route.
  @Get('costs')
  costs(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
    @Query() q: CostsQuery,
  ): Promise<ProgramCostDto[]> {
    return this.programs.costs(user.id, id, q.date);
  }

  @Patch(':programId')
  update(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
    @Param('programId') programId: string,
    @Body() dto: UpdateProgramDto,
  ): Promise<ApplianceProgramDto> {
    return this.programs.update(user.id, id, programId, dto);
  }

  @Post(':programId/select')
  select(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
    @Param('programId') programId: string,
  ): Promise<ApplianceDto> {
    return this.programs.select(user.id, id, programId);
  }
}
