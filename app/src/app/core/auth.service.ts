import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import type { AuthResponseDto, AuthUserDto } from '@energy/shared-types';

const TOKEN_KEY = 'et_token';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly _token = signal<string | null>(this.readToken());
  private readonly _user = signal<AuthUserDto | null>(null);

  readonly user = this._user.asReadonly();
  readonly isLoggedIn = computed(() => this._token() !== null);

  constructor() {
    // Restore the user for an existing session; a bad token is cleared (the 401 interceptor handles redirect).
    if (this._token()) {
      this.http.get<AuthUserDto>('/api/auth/me').subscribe({
        next: (u) => this._user.set(u),
        error: (e) => {
          if (e?.status === 401) {
            this.logout();
            void this.router.navigateByUrl('/login');
          }
        },
      });
    }
  }

  login(email: string, password: string): Observable<AuthResponseDto> {
    return this.http.post<AuthResponseDto>('/api/auth/login', { email, password }).pipe(tap((r) => this.store(r)));
  }

  register(email: string, password: string): Observable<AuthResponseDto> {
    return this.http.post<AuthResponseDto>('/api/auth/register', { email, password }).pipe(tap((r) => this.store(r)));
  }

  demo(): Observable<AuthResponseDto> {
    return this.http.post<AuthResponseDto>('/api/auth/demo', {}).pipe(tap((r) => this.store(r)));
  }

  logout(): void {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage unavailable */
    }
    this._token.set(null);
    this._user.set(null);
  }

  token(): string | null {
    return this._token();
  }

  private store(r: AuthResponseDto): void {
    try {
      localStorage.setItem(TOKEN_KEY, r.accessToken);
    } catch {
      /* storage unavailable */
    }
    this._token.set(r.accessToken);
    this._user.set(r.user);
  }

  private readToken(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  }
}
