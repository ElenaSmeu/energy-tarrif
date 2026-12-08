import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { LoginComponent } from './login.component';
import { AuthService } from '../../core/auth.service';

describe('LoginComponent', () => {
  const auth = { demo: vi.fn(), login: vi.fn(), register: vi.fn() };
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    Object.values(auth).forEach((f) => f.mockReset());
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  });

  function create() {
    const f = TestBed.createComponent(LoginComponent);
    f.detectChanges();
    return f;
  }
  const click = (f: ReturnType<typeof create>, id: string) => {
    const el = f.nativeElement.querySelector(`[data-test="${id}"]`) as HTMLButtonElement;
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    f.detectChanges();
  };

  it('Try demo calls demo() then navigates to /dashboard', () => {
    auth.demo.mockReturnValue(of({}));
    const f = create();
    click(f, 'demo');
    expect(auth.demo).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/dashboard');
  });

  it('login with credentials navigates on success', () => {
    auth.login.mockReturnValue(of({}));
    const f = create();
    f.componentInstance.form.setValue({ email: 'a@b.co', password: 'secret123' });
    click(f, 'login');
    expect(auth.login).toHaveBeenCalledWith('a@b.co', 'secret123');
    expect(navigate).toHaveBeenCalledWith('/dashboard');
  });

  it('shows the server error inline and does not navigate', () => {
    auth.login.mockReturnValue(throwError(() => ({ status: 401, error: { message: 'Invalid credentials' } })));
    const f = create();
    f.componentInstance.form.setValue({ email: 'a@b.co', password: 'wrongpass' });
    click(f, 'login');
    expect(f.nativeElement.querySelector('[data-test="error"]').textContent).toContain('Invalid credentials');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not call the API for an invalid form', () => {
    const f = create();
    click(f, 'login');
    expect(auth.login).not.toHaveBeenCalled();
  });
});
