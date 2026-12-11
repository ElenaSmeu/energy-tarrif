export type AlertDirection = 'BELOW' | 'ABOVE';
export interface PricePointDto {
  startsAt: string;
  valueCtKwh: number;
} // ISO UTC
export interface PriceStatsDto {
  day: string;
  avg: number;
  min: number;
  max: number;
} // day 'YYYY-MM-DD' Vienna
export interface AuthUserDto {
  id: string;
  email: string;
  isDemo: boolean;
}
export interface AuthResponseDto {
  accessToken: string;
  user: AuthUserDto;
}
export interface AlertDto {
  id: string;
  name: string;
  direction: AlertDirection;
  thresholdCt: number;
  active: boolean;
  createdAt: string;
}
export interface AlertEventDto {
  id: string;
  alertId: string;
  alertName: string;
  slotStartsAt: string;
  valueCtKwh: number;
  triggeredAt: string;
}
export interface ApplianceDto {
  id: string;
  name: string;
  durationMin: number;
  powerKw: number;
  earliestStart: string; // 'HH:mm'
  latestEnd: string; // 'HH:mm'
  selectedProgramId: string | null;
  cyclesPerWeek: number;
  hasManual: boolean;
}
export interface RecommendationDto {
  startsAt: string;
  endsAt: string;
  avgCtKwh: number;
  estimatedCostCt: number;
}
export interface IngestionRunDto {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  status: 'RUNNING' | 'SUCCESS' | 'FAILED';
  rowsUpserted: number;
  error: string | null;
}
export interface FeaturesDto {
  ai: boolean;
  aiAllowed: boolean;
  uploadMode: 'blob' | 'local';
}
export interface ManualDocumentDto {
  id: string;
  filename: string;
  pageCount: number;
  status: 'PROCESSING' | 'READY' | 'FAILED';
  error: string | null;
  createdAt: string;
}
export interface ApplianceProgramDto {
  id: string;
  name: string;
  energyKwh: number | null;
  durationMin: number | null;
  sourcePages: number[];
  quote: string;
  origin: 'EXTRACTED' | 'USER';
  complete: boolean;
}
export interface ProgramCostDto {
  programId: string;
  nowCt: number | null;
  cheapest: RecommendationDto | null;
  monthlyCt: number | null;
  basisDays: number;
}
export interface ManualImportResultDto {
  appliance: ApplianceDto;
  document: ManualDocumentDto;
  programs: ApplianceProgramDto[];
  standbyW: number | null;
  notes: string[];
}
export interface ChatMessageDto {
  role: 'user' | 'assistant';
  content: string;
}
export interface ChatCitationDto {
  page: number;
  documentId: string;
  text: string;
}
