import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { RECOVER_NEUTRAL_MESSAGE, RecoverPage } from './recover.page';

describe('RecoverPage: recuperar contraseña', () => {
  function setup(request: (email: string) => Promise<void>) {
    const requestPasswordReset = vi.fn(request);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: { requestPasswordReset } }],
    });
    const fixture = TestBed.createComponent(RecoverPage);
    fixture.detectChanges();
    return { fixture, page: fixture.componentInstance, requestPasswordReset };
  }

  it('muestra siempre el mismo mensaje neutro al enviar', async () => {
    const { fixture, page, requestPasswordReset } = setup(async () => undefined);
    page.form.setValue({ email: 'Ana@Correo.cl' });
    await page.submit();
    fixture.detectChanges();
    expect(requestPasswordReset).toHaveBeenCalledWith('ana@correo.cl');
    expect(RECOVER_NEUTRAL_MESSAGE).toBe(
      'Si el correo tiene una cuenta, te llegará un enlace para crear una contraseña nueva.',
    );
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain(RECOVER_NEUTRAL_MESSAGE);
  });

  it('valida el correo junto al campo y no envía', async () => {
    const { fixture, page, requestPasswordReset } = setup(async () => undefined);
    page.form.setValue({ email: 'sin-arroba' });
    await page.submit();
    fixture.detectChanges();
    expect(requestPasswordReset).not.toHaveBeenCalled();
    const input = fixture.nativeElement.querySelector('#rec-email') as HTMLInputElement;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('rec-email-error');
    expect(fixture.nativeElement.querySelector('#rec-email-error').getAttribute('role')).toBe('alert');
  });

  it('un fallo de red no muestra el mensaje neutro y permite reintentar', async () => {
    const { page } = setup(async () => {
      throw new Error('network');
    });
    page.form.setValue({ email: 'a@b.cl' });
    await page.submit();
    expect(page.sent()).toBe(false);
    expect(page.error()).toContain('Revisa tu internet');
    expect(page.busy()).toBe(false);
  });

  it('no envía dos veces mientras espera', async () => {
    let release!: () => void;
    const { page, requestPasswordReset } = setup(() => new Promise<void>((r) => (release = r)));
    page.form.setValue({ email: 'a@b.cl' });
    const first = page.submit();
    await page.submit();
    release();
    await first;
    expect(requestPasswordReset).toHaveBeenCalledTimes(1);
  });
});
