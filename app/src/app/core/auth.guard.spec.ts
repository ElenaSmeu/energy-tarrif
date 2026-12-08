import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { authGuard, loginRedirectGuard } from './auth.guard';
import { AuthService } from './auth.service';

describe('guards', () => {
  const loggedIn = signal(false);
  beforeEach(() => {
    loggedIn.set(false);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: { isLoggedIn: loggedIn } }],
    });
  });
  const run = (g: typeof authGuard) => TestBed.runInInjectionContext(() => g({} as never, {} as never));

  it('authGuard redirects to /login when logged out', () => {
    const r = run(authGuard) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(r)).toBe('/login');
  });
  it('authGuard allows when logged in', () => {
    loggedIn.set(true);
    expect(run(authGuard)).toBe(true);
  });
  it('loginRedirectGuard sends logged-in users to /dashboard', () => {
    loggedIn.set(true);
    const r = run(loginRedirectGuard) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(r)).toBe('/dashboard');
  });
  it('loginRedirectGuard allows logged-out users', () => {
    expect(run(loginRedirectGuard)).toBe(true);
  });
});
