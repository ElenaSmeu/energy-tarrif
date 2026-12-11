import { fileURLToPath } from 'node:url';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { VoyageAIClient } from 'voyageai';
import { AiAccessService } from './ai-access.service.js';
import { BlobFileStore } from './file-store.blob.js';
import { LocalFileStore } from './file-store.local.js';
import { FeaturesController } from './features.controller.js';
import {
  AiUnavailableError,
  EMBEDDER,
  FILE_STORE,
  LLM_CLIENT,
  type FileStore,
  type LlmClient,
} from './ports.js';
import { DEFAULT_VOYAGE_MODEL, VoyageEmbedder } from './voyage.embedder.js';

/** services/energy-prices/.files, from both src/manuals and dist/manuals. */
const DEFAULT_FILES_DIR = fileURLToPath(
  new URL('../../.files', import.meta.url),
);
export const FILE_TOKEN_TTL = '10m';

const unavailableLlm: LlmClient = {
  extract: () => Promise.reject(new AiUnavailableError('LLM not configured')),
  async *chat() {
    yield { type: 'error', message: 'LLM not configured' };
  },
};

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.getOrThrow<string>('JWT_SECRET'),
      }),
    }),
  ],
  controllers: [FeaturesController],
  providers: [
    AiAccessService,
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
    // Replaced by AnthropicLlmClient in Task 7.
    { provide: LLM_CLIENT, useValue: unavailableLlm },
  ],
  exports: [AiAccessService, FILE_STORE, EMBEDDER, LLM_CLIENT],
})
export class ManualsModule {}
