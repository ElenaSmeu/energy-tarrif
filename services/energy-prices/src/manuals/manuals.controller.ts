/// <reference types="multer" />
import type { Request, Response } from 'express';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import type {
  AuthUserDto,
  ManualDocumentDto,
  ManualImportResultDto,
} from '@energy/shared-types';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { Public } from '../auth/public.decorator.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CanImportGuard } from './ai-access.guard.js';
import { AiAccessService } from './ai-access.service.js';
import { ImportManualDto } from './dto/import-manual.dto.js';
import { documentToDto } from './manual-dto.js';
import { MAX_PDF_BYTES, ManualImportService } from './manual-import.service.js';
import { FILE_STORE, FileNotFoundError, type FileStore } from './ports.js';

@ApiTags('manuals')
@ApiBearerAuth()
@Controller()
export class ManualsController {
  constructor(
    private readonly importer: ManualImportService,
    private readonly access: AiAccessService,
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @Inject(FILE_STORE) private readonly files: FileStore,
  ) {}

  /** Vercel Blob client-upload token (blob mode). */
  @Post('manuals/upload-token')
  async uploadToken(
    @CurrentUser() user: AuthUserDto,
    @Body() body: HandleUploadBody,
    @Req() req: Request,
  ): Promise<unknown> {
    if (this.files.mode !== 'blob') {
      throw new BadRequestException('Blob uploads are not enabled');
    }
    return handleUpload({
      body,
      request: req,
      token: this.config.get<string>('BLOB_READ_WRITE_TOKEN'),
      onBeforeGenerateToken: async (pathname) => {
        await this.access.assertCanUse(user, 'IMPORT');
        if (!pathname.toLowerCase().endsWith('.pdf')) {
          throw new BadRequestException('Only PDF files are supported');
        }
        return {
          allowedContentTypes: ['application/pdf'],
          maximumSizeInBytes: MAX_PDF_BYTES,
          addRandomSuffix: true,
        };
      },
    });
  }

  /** Multipart upload to local disk (local mode). */
  @Post('manuals/local-upload')
  @UseGuards(CanImportGuard)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_PDF_BYTES, files: 1 } }),
  )
  async localUpload(
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<{ fileKey: string }> {
    if (this.files.mode !== 'local') {
      throw new BadRequestException('Local uploads are not enabled');
    }
    if (!file) throw new BadRequestException('file is required');
    if (!file.originalname.toLowerCase().endsWith('.pdf')) {
      throw new BadRequestException('Only PDF files are supported');
    }
    return {
      fileKey: await this.files.save(
        new Uint8Array(file.buffer),
        file.originalname,
      ),
    };
  }

  @Post('appliances/import')
  importNew(
    @CurrentUser() user: AuthUserDto,
    @Body() dto: ImportManualDto,
  ): Promise<ManualImportResultDto> {
    return this.importer.import(user, dto);
  }

  @Post('appliances/:id/manuals')
  attach(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
    @Body() dto: ImportManualDto,
  ): Promise<ManualImportResultDto> {
    return this.importer.import(user, {
      fileKey: dto.fileKey,
      filename: dto.filename,
      applianceId: id,
    });
  }

  @Get('appliances/:id/manuals')
  async list(
    @CurrentUser() user: AuthUserDto,
    @Param('id') id: string,
  ): Promise<ManualDocumentDto[]> {
    const a = await this.prisma.appliance.findFirst({
      where: { id, userId: user.id },
      select: { id: true },
    });
    if (!a) throw new NotFoundException('Appliance not found');
    const docs = await this.prisma.manualDocument.findMany({
      where: { applianceId: id },
      orderBy: { createdAt: 'asc' },
    });
    return docs.map(documentToDto);
  }

  /** A URL the browser can open (presigned blob URL or signed local route). */
  @Get('manuals/:docId/link')
  async link(
    @CurrentUser() user: AuthUserDto,
    @Param('docId') docId: string,
  ): Promise<{ url: string }> {
    const doc = await this.prisma.manualDocument.findFirst({
      where: { id: docId, userId: user.id },
    });
    if (!doc) throw new NotFoundException('Manual not found');
    return { url: await this.files.publicUrl(doc.fileKey) };
  }

  /** Local mode: streams a PDF for a short-lived signed token. */
  @Public()
  @Get('manuals/files/:id')
  async file(
    @Param('id') id: string,
    @Query('token') token: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    let fileKey: unknown;
    try {
      const payload = await this.jwt.verifyAsync<{
        fileKey?: unknown;
        purpose?: unknown;
      }>(token ?? '');
      if (payload.purpose !== 'manual-file') throw new Error('wrong purpose');
      fileKey = payload.fileKey;
    } catch {
      throw new UnauthorizedException('Link expired or invalid');
    }
    if (fileKey !== `local:${id}.pdf` || this.files.mode !== 'local') {
      throw new UnauthorizedException('Link expired or invalid');
    }
    let bytes: Uint8Array;
    try {
      bytes = await this.files.read(fileKey);
    } catch (err) {
      if (err instanceof FileNotFoundError)
        throw new NotFoundException('File not found');
      throw err;
    }
    res
      .status(200)
      .set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, max-age=600',
      })
      .send(Buffer.from(bytes));
  }
}
