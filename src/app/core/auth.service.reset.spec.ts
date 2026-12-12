import { TestBed } from '@angular/core/testing';
import { Capacitor } from '@capacitor/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService, isValidPassword, resetRedirectUrl, translateAuthError } from './auth.service';
import { ExerciseService } from './exercise.service';
import { SupabaseService } from './supabase.service';

describe('AuthService: recuperar y cambiar la contraseña', () => {
  const resetPasswordForEmail = vi.fn();
  const updateUser = vi.fn();
  const signOutAuth = vi.fn();
  let authEvent: (event: string, session: unknown) => void;

  beforeEach(() => {
    localStorage.clear();
    resetPasswordForEmail.mockReset().mockResolvedValue({ data: {}, error: null });
    updateUser.mockReset().mockResolvedValue({ data: {}, error: null });
    signOutAuth.mockReset().mockResolvedValue({ error: null });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: ExerciseService, useValue: { reset: vi.fn() } },
        {
          provide: SupabaseService,
          useValue: {
            client: {
              auth: {
                getSession: async () => ({ data: { session: null } }),
                onAuthStateChange: (cb: typeof authEvent) => (authEvent = cb),
                resetPasswordForEmail,
                updateUser,
                signOut: signOutAuth,
              },
            },
          },
        },
      ],
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('requestPasswordReset pide el correo con redirectTo a /restablecer del origen actual', async () => {
    await TestBed.inject(AuthService).requestPasswordReset('  ana@example.test ');
    expect(resetPasswordForEmail).toHaveBeenCalledWith('ana@example.test', {
      redirectTo: `${window.location.origin}/restablecer`,
    });
  });

  it('en la APK usa la URL pública de la PWA del entorno (o nada si no está configurada)', () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    // environment.publicAppUrl de la configuración de pruebas.
    const url = resetRedirectUrl();
    expect(url === undefined || url.endsWith('/restablecer')).toBe(true);
    expect(url ?? '').not.toContain('localhost:4200/restablecer/restablecer');
  });

  it('la respuesta es neutra: un error "usuario no existe" o de validación no se propaga', async () => {
    const svc = TestBed.inject(AuthService);
    resetPasswordForEmail.mockResolvedValue({ data: null, error: { message: 'User not found', status: 400 } });
    await expect(svc.requestPasswordReset('nadie@example.test')).resolves.toBeUndefined();
    resetPasswordForEmail.mockResolvedValue({
      data: null,
      error: { message: 'Email address is invalid', status: 422 },
    });
    await expect(svc.requestPasswordReset('mal')).resolves.toBeUndefined();
  });

  it('solo falla por conexión o límite de envíos, con mensaje genérico', async () => {
    const svc = TestBed.inject(AuthService);
    resetPasswordForEmail.mockResolvedValue({ data: null, error: { message: 'Failed to fetch', status: 0 } });
    await expect(svc.requestPasswordReset('a@example.test')).rejects.toThrow('No se pudo conectar');
    resetPasswordForEmail.mockResolvedValue({ data: null, error: { message: 'rate limit exceeded', status: 429 } });
    await expect(svc.requestPasswordReset('a@example.test')).rejects.toThrow('Demasiados intentos');
    resetPasswordForEmail.mockRejectedValue(new TypeError('network down'));
    await expect(svc.requestPasswordReset('a@example.test')).rejects.toThrow('No se pudo conectar');
  });

  it('un correo vacío no llama al servidor', async () => {
    await TestBed.inject(AuthService).requestPasswordReset('   ');
    expect(resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it.each([
    ['corta1', false],
    ['soloLetrasAqui', false],
    ['123456789', false],
    ['clave1234', true],
    ['Abcdefg1', true],
  ])('isValidPassword(%s) = %s (mín. 8, letras y dígitos)', (pwd, ok) => {
    expect(isValidPassword(pwd)).toBe(ok);
  });

  it('updatePassword valida antes de llamar al servidor', async () => {
    const svc = TestBed.inject(AuthService);
    await expect(svc.updatePassword('corta1')).rejects.toThrow('al menos 8 caracteres');
    await expect(svc.updatePassword('sololetrasaqui')).rejects.toThrow('letras y números');
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('updatePassword cambia la contraseña y apaga recoveryMode; si falla, lo deja y traduce el error', async () => {
    const svc = TestBed.inject(AuthService);
    authEvent('PASSWORD_RECOVERY', null);
    expect(svc.recoveryMode()).toBe(true);

    updateUser.mockResolvedValueOnce({
      data: null,
      error: { message: 'New password should be different from the old password.' },
    });
    await expect(svc.updatePassword('clave1234')).rejects.toThrow();
    expect(svc.recoveryMode()).toBe(true);

    await svc.updatePassword('clave1234');
    expect(updateUser).toHaveBeenLastCalledWith({ password: 'clave1234' });
    expect(svc.recoveryMode()).toBe(false);
  });

  it('PASSWORD_RECOVERY activa recoveryMode y SIGNED_OUT lo apaga', () => {
    const svc = TestBed.inject(AuthService);
    expect(svc.recoveryMode()).toBe(false);
    authEvent('PASSWORD_RECOVERY', null);
    expect(svc.recoveryMode()).toBe(true);
    authEvent('SIGNED_OUT', null);
    expect(svc.recoveryMode()).toBe(false);
  });

  it('translateAuthError distingue "contraseña igual a la anterior" del error de longitud', () => {
    expect(translateAuthError('New password should be different from the old password.')).toBe(
      'La nueva contraseña debe ser distinta de la anterior.',
    );
    expect(translateAuthError('Password should be at least 8 characters.')).toContain('al menos 8 caracteres');
  });

  it('tras cambiar la contraseña revoca las demás sesiones (scope others); si eso falla, no es un error', async () => {
    const svc = TestBed.inject(AuthService);
    await svc.updatePassword('clave1234');
    expect(signOutAuth).toHaveBeenCalledWith({ scope: 'others' });

    signOutAuth.mockRejectedValue(new Error('sin red'));
    await expect(svc.updatePassword('clave5678')).resolves.toBeUndefined();
  });

  it('si updateUser falla, no se revocan sesiones', async () => {
    updateUser.mockResolvedValue({ data: null, error: { message: 'x' } });
    await expect(TestBed.inject(AuthService).updatePassword('clave1234')).rejects.toThrow();
    expect(signOutAuth).not.toHaveBeenCalled();
  });
});
