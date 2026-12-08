import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';

describe('AuthService /auth/me', () => {
  const router = { navigateByUrl: vi.fn() };
  const store = new Map<string, string>();
  beforeEach(() => {
    router.navigateByUrl.mockReset();
    store.clear();
    store.set('et_token', 'stale');
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
      ],
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('clears the token and navigates to /login on 401', () => {
    const svc = TestBed.inject(AuthService);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/auth/me')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(svc.isLoggedIn()).toBe(false);
    expect(store.has('et_token')).toBe(false);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/login');
  });

  it('keeps the session on other errors', () => {
    const svc = TestBed.inject(AuthService);
    TestBed.inject(HttpTestingController)
      .expectOne('/api/auth/me')
      .flush({}, { status: 500, statusText: 'Server Error' });
    expect(svc.isLoggedIn()).toBe(true);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });
});
