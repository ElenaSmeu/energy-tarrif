import { fileURLToPath } from 'node:url';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import Anthropic from '@anthropic-ai/sdk';
import { VoyageAIClient } from 'voyageai';
import { AnthropicLlmClient } from './anthropic.llm.js';
import { AiAccessService } from './ai-access.service.js';
import { BlobFileStore } from './file-store.blob.js';
import { LocalFileStore } from './file-store.local.js';
import { CanImportGuard } from './ai-access.guard.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { FeaturesController } from './features.controller.js';
import { ManualImportService } from './manual-import.service.js';
import { ManualsController } from './manuals.controller.js';
import { ProgramsController } from './programs.controller.js';
import { ProgramsService } from './programs.service.js';
import { RetrievalService } from './retrieval.js';
import { IngestionModule } from '../ingestion/ingestion.module.js';
import { PricesModule } from '../prices/prices.module.js';
import { EMBEDDER, FILE_STORE, LLM_CLIENT, type FileStore } from './ports.js';
import { DEFAULT_VOYAGE_MODEL, VoyageEmbedder } from './voyage.embedder.js';

/** services/energy-prices/.files, from both src/manuals and dist/manuals. */
const DEFAULT_FILES_DIR = fileURLToPath(
  new URL('../../.files', import.meta.url),
);
export const FILE_TOKEN_TTL = '10m';

@Module({
  imports: [
    PricesModule,
    IngestionModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
      }),
    }),
  ],
  controllers: [
    FeaturesController,
    ManualsController,
    ProgramsController,
    ChatController,
  ],
  providers: [
    AiAccessService,
    CanImportGuard,
    RetrievalService,
    ManualImportService,
    ProgramsService,
    ChatService,
    {
      provide: FILE_STORE,
      inject: [ConfigService, JwtService],
      useFactory: (config: ConfigService, jwt: JwtService): FileStore => {
        const token = config.get<string>('BLOB_READ_WRITE_TOKEN');
        if (token) return new BlobFileStore(token);
        return new LocalFileStore(
          config.get<string>('LOCAL_FILES_DIR') || DEFAULT_FILES_DIR,
          (fileKey) =>
            jwt.sign(
              { fileKey, purpose: 'manual-file' },
              { expiresIn: FILE_TOKEN_TTL },
            ),
        );
      },
    },
    {
      provide: EMBEDDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new VoyageEmbedder(
          new VoyageAIClient({
            apiKey: config.get<string>('VOYAGE_API_KEY') ?? '',
          }),
          config.get<string>('VOYAGE_MODEL') || DEFAULT_VOYAGE_MODEL,
        ),
    },
    {
      provide: LLM_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new AnthropicLlmClient(
          new Anthropic({
            apiKey: config.get<string>('ANTHROPIC_API_KEY') ?? '',
          }),
        ),
    },
  ],
  exports: [
    AiAccessService,
    RetrievalService,
    FILE_STORE,
    EMBEDDER,
    LLM_CLIENT,
  ],
})
export class ManualsModule {}
