import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type {
  ApplianceDto,
  AuthUserDto,
  RecommendationDto,
} from '@energy/shared-types';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { AppliancesService } from './appliances.service.js';
import { CreateApplianceDto } from './dto/create-appliance.dto.js';
import { RecommendationQuery } from './dto/recommendation.query.js';
import { UpdateApplianceDto } from './dto/update-appliance.dto.js';

@ApiTags('appliances')
@ApiBearerAuth()
@Controller('appliances')
export class AppliancesController {
  constructor(private readonly appliances: AppliancesService) {}

  @Get()
  list(@CurrentUser() user: AuthUserDto): Promise<ApplianceDto[]> {
    return this.appliances.list(user.id);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
  ): Promise<ApplianceDto> {
    return this.appliances.get(user.id, id);
  }

  @Get(':id/recommendation')
  recommendation(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
    @Query() q: RecommendationQuery,
  ): Promise<RecommendationDto> {
    return this.appliances.recommend(user.id, id, q.date);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: CreateApplianceDto,
  ): Promise<ApplianceDto> {
    return this.appliances.create(user.id, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
    @Body() dto: UpdateApplianceDto,
  ): Promise<ApplianceDto> {
    return this.appliances.update(user.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
  ): Promise<void> {
    return this.appliances.remove(user.id, id);
  }
}
