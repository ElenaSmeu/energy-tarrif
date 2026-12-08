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
  AlertDto,
  AlertEventDto,
  AuthUserDto,
} from '@energy/shared-types';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { AlertsService } from './alerts.service.js';
import { CreateAlertDto } from './dto/create-alert.dto.js';
import { EventsQuery } from './dto/events.query.js';
import { UpdateAlertDto } from './dto/update-alert.dto.js';

@ApiTags('alerts')
@ApiBearerAuth()
@Controller('alerts')
export class AlertsController {
  constructor(private readonly alerts: AlertsService) {}

  @Get()
  list(@CurrentUser() user: AuthUserDto): Promise<AlertDto[]> {
    return this.alerts.list(user.id);
  }

  // Literal route declared before ':id'.
  @Get('events')
  events(
    @CurrentUser() user: AuthUserDto,
    @Query() q: EventsQuery,
  ): Promise<AlertEventDto[]> {
    return this.alerts.events(user.id, q.limit);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
  ): Promise<AlertDto> {
    return this.alerts.get(user.id, id);
  }

  @Post()
  create(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: CreateAlertDto,
  ): Promise<AlertDto> {
    return this.alerts.create(user.id, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
    @Body() dto: UpdateAlertDto,
  ): Promise<AlertDto> {
    return this.alerts.update(user.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
  ): Promise<void> {
    return this.alerts.remove(user.id, id);
  }
}
