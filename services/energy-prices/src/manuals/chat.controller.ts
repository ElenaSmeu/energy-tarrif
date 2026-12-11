import type { Response } from 'express';
import { Body, Controller, Param, Post, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { AuthUserDto } from '@energy/shared-types';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { ChatService } from './chat.service.js';
import { ChatRequestDto } from './dto/chat.dto.js';

@ApiTags('manuals')
@ApiBearerAuth()
@Controller('appliances/:id/chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  /** Server-sent events: `data: <ChatEvent JSON>\n\n`, ending after `done` or `error`. */
  @Post()
  @ApiProduces('text/event-stream')
  async post(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
    @Body() dto: ChatRequestDto,
    @Res() res: Response,
  ): Promise<void> {
    const events = await this.chat.start(
      user,
      id,
      dto.messages.map((m) => ({ role: m.role, content: m.content })),
    );
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    for await (const event of events) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
    res.end();
  }
}
