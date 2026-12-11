import type { ChatCitationDto, ChatMessageDto } from '@energy/shared-types';

/* Injection tokens and interfaces for the external services of the manual
 * pipeline, so each can be swapped for a deterministic fake in tests. */

export const EMBEDDER = Symbol('EMBEDDER');
export interface Embedder {
  readonly model: string;
  embed(texts: string[], kind: 'document' | 'query'): Promise<number[][]>;
}

export class FileNotFoundError extends Error {
  constructor(fileKey: string) {
    super(`File not found: ${fileKey}`);
  }
}

export const FILE_STORE = Symbol('FILE_STORE');
export interface FileStore {
  readonly mode: 'blob' | 'local';
  /** Throws FileNotFoundError. */
  read(fileKey: string): Promise<Uint8Array>;
  /** Stores bytes and returns their fileKey (local-mode uploads only). */
  save(bytes: Uint8Array, filename: string): Promise<string>;
  delete(fileKey: string): Promise<void>;
  /** A URL a browser can open. */
  publicUrl(fileKey: string): Promise<string>;
  /** Whether the key points into this store (blob: our host; local: 'local:' prefix). */
  owns(fileKey: string): boolean;
}

export const LLM_CLIENT = Symbol('LLM_CLIENT');
export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}
export interface ExtractionChunk {
  id: string;
  page: number;
  text: string;
}
/** The extraction schema the model fills (spec §4). */
export interface RawExtraction {
  applianceType: string | null;
  programs: {
    name: string;
    energyKwh: number | null;
    durationMin: number | null;
    sourceChunkIds: string[];
    quote: string;
  }[];
  standbyW: { value: number; sourceChunkIds: string[] } | null;
  ratedPowerKw: { value: number; sourceChunkIds: string[] } | null;
  notes: string[];
}

export type ChatEvent =
  | { type: 'text'; text: string }
  | { type: 'citation'; citation: ChatCitationDto }
  | { type: 'done'; usage: LlmUsage }
  | { type: 'error'; message: string };

export interface ManualHit {
  chunkId: string;
  documentId: string;
  page: number;
  text: string;
}
export interface EstimateCostArgs {
  programId?: string;
  energyKwh?: number;
  durationMin?: number;
  startAt?: string;
  date?: string;
}
/** Tools bound server-side to one user's appliance; the model never sees ids it could swap. */
export interface ChatTools {
  searchManual(query: string): Promise<ManualHit[]>;
  estimateCost(args: EstimateCostArgs): Promise<unknown>;
}
export interface ChatTurnInput {
  history: ChatMessageDto[];
  tools: ChatTools;
  applianceName: string;
  /** This appliance's programs, so the model can pass a programId to estimate_cost. */
  programs: { id: string; name: string; complete: boolean }[];
}

export interface LlmClient {
  extract(
    chunks: ExtractionChunk[],
  ): Promise<{ result: RawExtraction; usage: LlmUsage }>;
  chat(input: ChatTurnInput): AsyncIterable<ChatEvent>;
}

export class AiRefusalError extends Error {}
export class AiUnavailableError extends Error {}
