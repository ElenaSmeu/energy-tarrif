import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  AlertDto,
  AlertEventDto,
  ApplianceDto,
  PricePointDto,
  PriceStatsDto,
  RecommendationDto,
} from '@energy/shared-types';

export type AlertInput = Pick<AlertDto, 'name' | 'direction' | 'thresholdCt'> & { active?: boolean };
export type ApplianceInput = Omit<
  ApplianceDto,
  'id' | 'selectedProgramId' | 'cyclesPerWeek' | 'hasManual'
>;

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  priceRange(from: string, to: string) {
    return this.http.get<PricePointDto[]>('/api/prices', { params: new HttpParams().set('from', from).set('to', to) });
  }
  priceStats(from: string, to: string) {
    return this.http.get<PriceStatsDto[]>('/api/prices/stats', {
      params: new HttpParams().set('from', from).set('to', to),
    });
  }

  alerts() {
    return this.http.get<AlertDto[]>('/api/alerts');
  }
  createAlert(body: AlertInput) {
    return this.http.post<AlertDto>('/api/alerts', body);
  }
  updateAlert(id: string, body: Partial<AlertInput>) {
    return this.http.patch<AlertDto>(`/api/alerts/${id}`, body);
  }
  deleteAlert(id: string) {
    return this.http.delete<void>(`/api/alerts/${id}`);
  }
  alertEvents(limit?: number) {
    let params = new HttpParams();
    if (limit !== undefined) params = params.set('limit', limit);
    return this.http.get<AlertEventDto[]>('/api/alerts/events', { params });
  }

  appliances() {
    return this.http.get<ApplianceDto[]>('/api/appliances');
  }
  createAppliance(body: ApplianceInput) {
    return this.http.post<ApplianceDto>('/api/appliances', body);
  }
  updateAppliance(id: string, body: Partial<ApplianceInput>) {
    return this.http.patch<ApplianceDto>(`/api/appliances/${id}`, body);
  }
  deleteAppliance(id: string) {
    return this.http.delete<void>(`/api/appliances/${id}`);
  }
  recommendation(id: string, date?: string) {
    let params = new HttpParams();
    if (date) params = params.set('date', date);
    return this.http.get<RecommendationDto>(`/api/appliances/${id}/recommendation`, { params });
  }
}
