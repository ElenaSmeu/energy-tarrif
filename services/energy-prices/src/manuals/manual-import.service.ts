import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AuthUserDto, ManualImportResultDto } from '@energy/shared-types';
import { toDto, WITH_DOC_COUNT } from '../appliances/appliances.service.js';
import { windowLengthMin } from '../appliances/resolve-window.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AiAccessService } from './ai-access.service.js';
import { toHttpError } from './anthropic.llm.js';
import { chunkPages } from './chunker.js';
import { validateExtraction } from './extraction.js';
import { documentToDto, isComplete, programToDto } from './manual-dto.js';
import { extractPdfPages, PdfPageLimitError } from './pdf-text.js';
import {
  EMBEDDER,
  type Embedder,
  type ExtractionChunk,
  FILE_STORE,
  FileNotFoundError,
  type FileStore,
  LLM_CLIENT,
  type LlmClient,
} from './ports.js';
import { programLoad } from './program-cost.js';
import { EXTRACTION_QUERIES } from './prompts.js';
import { RetrievalService } from './retrieval.js';

export const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MIN_TEXT_CHARS = 200;
const NO_TEXT = 'This PDF has no text layer (scanned?)';

/** Upload → text → chunks → embeddings → retrieval → Claude extraction → programs. */
@Injectable()
export class ManualImportService {
  private readonly logger = new Logger(ManualImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AiAccessService,
    private readonly retrieval: RetrievalService,
    @Inject(FILE_STORE) private readonly files: FileStore,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
    @Inject(LLM_CLIENT) private readonly llm: LlmClient,
  ) {}

  async import(
    user: AuthUserDto,
    input: { fileKey: string; filename: string; applianceId?: string },
  ): Promise<ManualImportResultDto> {
    await this.access.assertCanUse(user, 'IMPORT');
    if (!input.filename.toLowerCase().endsWith('.pdf')) {
      throw new BadRequestException('Only PDF files are supported');
    }
    if (!this.files.owns(input.fileKey)) {
      throw new BadRequestException('Unknown file');
    }

    const applianceId = input.applianceId
      ? await this.assertOwned(user.id, input.applianceId)
      : await this.createDraftAppliance(user.id, input.filename);

    const doc = await this.prisma.manualDocument.create({
      data: {
        applianceId,
        userId: user.id,
        filename: input.filename,
        fileKey: input.fileKey,
        pageCount: 0,
        status: 'PROCESSING',
      },
    });

    try {
      const result = await this.process(
        user,
        applianceId,
        doc.id,
        input.fileKey,
      );
      return result;
    } catch (err) {
      const mapped = this.mapError(err);
      const message =
        mapped instanceof HttpException ? mapped.message : 'Import failed';
      if (!(mapped instanceof HttpException)) {
        this.logger.error(`Import ${doc.id} failed: ${String(err)}`);
      }
      await this.prisma.manualDocument.update({
        where: { id: doc.id },
        data: { status: 'FAILED', error: message },
      });
      throw mapped;
    }
  }

  private async process(
    user: AuthUserDto,
    applianceId: string,
    documentId: string,
    fileKey: string,
  ): Promise<ManualImportResultDto> {
    const bytes = await this.files.read(fileKey);
    if (bytes.byteLength > MAX_PDF_BYTES) {
      throw new PayloadTooLargeException('PDF is larger than 20 MB');
    }
    const pages = await extractPdfPages(bytes);
    await this.prisma.manualDocument.update({
      where: { id: documentId },
      data: { pageCount: pages.length },
    });
    if (pages.join('').replace(/\s/g, '').length < MIN_TEXT_CHARS) {
      throw new UnprocessableEntityException(NO_TEXT);
    }

    // Chunk, embed, store.
    const chunks = chunkPages(pages);
    const vectors = await this.embedder.embed(
      chunks.map((c) => c.text),
      'document',
    );
    await this.prisma.manualChunk.createMany({
      data: chunks.map((c, i) => ({
        documentId,
        page: c.page,
        index: c.index,
        text: c.text,
        embedding: vectors[i],
      })),
    });
    await this.prisma.manualDocument.update({
      where: { id: documentId },
      data: { embeddingModel: this.embedder.model },
    });

    // Retrieve with fixed queries, then extract with Claude.
    const hits = new Map<string, ExtractionChunk & { index: number }>();
    for (const q of EXTRACTION_QUERIES) {
      for (const h of await this.retrieval.search(
        applianceId,
        q,
        8,
        documentId,
      )) {
        hits.set(h.chunkId, {
          id: h.chunkId,
          page: h.page,
          text: h.text,
          index: 0,
        });
      }
    }
    const rows = await this.prisma.manualChunk.findMany({
      where: { id: { in: [...hits.keys()] } },
      select: { id: true, index: true },
    });
    for (const r of rows) hits.get(r.id)!.index = r.index;
    const selected = [...hits.values()]
      .sort((a, b) => a.page - b.page || a.index - b.index)
      .map(({ id, page, text }) => ({ id, page, text }));

    const { result, usage } = await this.llm.extract(selected);
    const extraction = validateExtraction(result, selected);

    await this.replacePrograms(applianceId, extraction.programs);
    await this.prisma.manualDocument.update({
      where: { id: documentId },
      data: { status: 'READY', error: null },
    });
    await this.access.record(user.id, 'IMPORT', usage);

    const [appliance, document, programs] = await Promise.all([
      this.prisma.appliance.findUniqueOrThrow({
        where: { id: applianceId },
        include: WITH_DOC_COUNT,
      }),
      this.prisma.manualDocument.findUniqueOrThrow({
        where: { id: documentId },
      }),
      this.prisma.applianceProgram.findMany({
        where: { applianceId },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    return {
      appliance: toDto(appliance),
      document: documentToDto(document),
      programs: programs.map(programToDto),
      standbyW: extraction.standbyW?.value ?? null,
      notes: extraction.notes,
    };
  }

  /**
   * Replaces EXTRACTED programs; USER-edited programs are never overwritten
   * (an extracted program with the same name is skipped). Keeps or picks the
   * selected program and derives the appliance's duration/power from it.
   */
  private async replacePrograms(
    applianceId: string,
    programs: ReturnType<typeof validateExtraction>['programs'],
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const appliance = await tx.appliance.findUniqueOrThrow({
        where: { id: applianceId },
      });
      const existing = await tx.applianceProgram.findMany({
        where: { applianceId },
      });
      const userNames = new Set(
        existing
          .filter((p) => p.origin === 'USER')
          .map((p) => p.name.toLowerCase()),
      );
      const selectedBefore = existing.find(
        (p) => p.id === appliance.selectedProgramId,
      );

      await tx.applianceProgram.deleteMany({
        where: { applianceId, origin: 'EXTRACTED' },
      });
      for (const p of programs) {
        if (userNames.has(p.name.toLowerCase())) continue;
        await tx.applianceProgram.create({
          data: {
            applianceId,
            name: p.name,
            energyKwh: p.energyKwh,
            durationMin: p.durationMin,
            sourcePages: p.sourcePages,
            quote: p.quote,
            origin: 'EXTRACTED',
          },
        });
      }

      const all = await tx.applianceProgram.findMany({
        where: { applianceId },
        orderBy: { createdAt: 'asc' },
      });
      // Keep the selection if it survived; re-find a replaced extracted one by name.
      const selected =
        all.find((p) => p.id === selectedBefore?.id) ??
        all.find(
          (p) =>
            selectedBefore !== undefined &&
            p.name.toLowerCase() === selectedBefore.name.toLowerCase(),
        ) ??
        all.find(isComplete);
      if (!selected) {
        await tx.appliance.update({
          where: { id: applianceId },
          data: { selectedProgramId: null },
        });
        return;
      }
      const data: {
        selectedProgramId: string;
        durationMin?: number;
        powerKw?: number;
      } = {
        selectedProgramId: selected.id,
      };
      if (isComplete(selected)) {
        const load = programLoad(
          selected.energyKwh!.toNumber(),
          selected.durationMin!,
        );
        // Only derive the run if it fits the appliance's allowed window.
        if (
          load.billedMin <=
          windowLengthMin(appliance.earliestStart, appliance.latestEnd)
        ) {
          data.durationMin = load.billedMin;
          data.powerKw = load.powerKw;
        }
      }
      await tx.appliance.update({ where: { id: applianceId }, data });
    });
  }

  private async assertOwned(userId: string, id: string): Promise<string> {
    const a = await this.prisma.appliance.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!a) throw new NotFoundException('Appliance not found');
    return a.id;
  }

  private async createDraftAppliance(
    userId: string,
    filename: string,
  ): Promise<string> {
    const name =
      filename
        .replace(/\.pdf$/i, '')
        .trim()
        .slice(0, 80) || 'Appliance';
    const a = await this.prisma.appliance.create({
      data: {
        userId,
        name,
        durationMin: 60,
        powerKw: 1,
        earliestStart: '22:00',
        latestEnd: '07:00',
      },
    });
    return a.id;
  }

  private mapError(err: unknown): unknown {
    if (err instanceof FileNotFoundError) {
      return new BadRequestException('Uploaded file not found');
    }
    if (err instanceof PdfPageLimitError) {
      return new UnprocessableEntityException('PDF has more than 150 pages');
    }
    if (err instanceof Error && err.name === 'InvalidPDFException') {
      return new UnprocessableEntityException(
        'This file is not a readable PDF',
      );
    }
    return toHttpError(err);
  }
}
