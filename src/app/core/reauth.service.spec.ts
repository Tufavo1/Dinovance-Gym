import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ReauthService } from './reauth.service';
import { SupabaseService } from './supabase.service';

describe('ReauthService (VULN-004)', () => {
  const signInWithPassword = vi.fn();

  function setup(email: string | null = 'yo@example.test') {
    signInWithPassword.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client: { auth: { signInWithPassword } } } },
        { provide: AuthService, useValue: { user: () => (email ? { id: 'u1', email } : null) } },
      ],
    });
    return TestBed.inject(ReauthService);
  }

  it('verifica con el correo de la sesión y devuelve true si la contraseña es correcta', async () => {
    const svc = setup();
    signInWithPassword.mockResolvedValue({ data: { session: {} }, error: null });
    await expect(svc.verifyPassword('Clave123')).resolves.toBe(true);
    expect(signInWithPassword).toHaveBeenCalledWith({ email: 'yo@example.test', password: 'Clave123' });
  });

  it('devuelve false con credenciales inválidas (400)', async () => {
    const svc = setup();
    signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' },
    });
    await expect(svc.verifyPassword('mala')).resolves.toBe(false);
  });

  it('un fallo de red NO se confunde con contraseña incorrecta: lanza', async () => {
    const svc = setup();
    signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { status: 0, name: 'AuthRetryableFetchError', message: 'Failed to fetch' },
    });
    await expect(svc.verifyPassword('Clave123')).rejects.toThrow();
  });

  it('sin sesión o sin correo, lanza y no llama al servidor', async () => {
    const svc = setup(null);
    await expect(svc.verifyPassword('Clave123')).rejects.toThrow();
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it('no verifica contraseñas vacías', async () => {
    const svc = setup();
    await expect(svc.verifyPassword('')).resolves.toBe(false);
    expect(signInWithPassword).not.toHaveBeenCalled();
  });
});
