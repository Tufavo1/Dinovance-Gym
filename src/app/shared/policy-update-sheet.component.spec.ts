import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { ConsentService } from '../core/consent.service';
import { PolicyUpdateSheetComponent } from './policy-update-sheet.component';

describe('PolicyUpdateSheetComponent: volver a aceptar la política', () => {
  const needsPolicyAcceptance = vi.fn<() => Promise<boolean>>();
  const acceptPolicy = vi.fn<() => Promise<string>>();
  const current = vi.fn<() => { policyVersion: string | null } | null>();

  async function setup(needs: boolean | Error, accepted: string | null = '2026-01-01') {
    needsPolicyAcceptance.mockReset();
    acceptPolicy.mockReset().mockResolvedValue('2026-12-21T10:00:00Z');
    current.mockReset().mockReturnValue({ policyVersion: accepted });
    if (needs instanceof Error) needsPolicyAcceptance.mockRejectedValue(needs);
    else needsPolicyAcceptance.mockResolvedValue(needs);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ConsentService, useValue: { needsPolicyAcceptance, acceptPolicy, current } },
      ],
    });
    // La hoja real (ion-modal) se prueba en e2e: abierta en jsdom, su trampa de foco entra en bucle con otras pruebas.
    TestBed.overrideComponent(PolicyUpdateSheetComponent, { set: { template: '', imports: [] } });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(PolicyUpdateSheetComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { c: fixture.componentInstance, navigate };
  }

  it('se abre cuando la persona aún no aceptó la versión vigente', async () => {
    const { c } = await setup(true);
    expect(c.open()).toBe(true);
    expect(c.title()).toBe('Actualizamos la política de privacidad');
  });

  it('para quien nunca aceptó, el título no dice "actualizamos"', async () => {
    const { c } = await setup(true, null);
    expect(c.title()).toBe('Acepta la política de privacidad');
  });

  it('no se abre si ya aceptó', async () => {
    const { c } = await setup(false);
    expect(c.open()).toBe(false);
  });

  it('si no se puede consultar (sin red), no molesta', async () => {
    const { c } = await setup(new Error('red'));
    expect(c.open()).toBe(false);
  });

  it('"Aceptar" registra la aceptación y cierra la hoja', async () => {
    const { c } = await setup(true);
    await c.accept();
    expect(acceptPolicy).toHaveBeenCalledTimes(1);
    expect(c.open()).toBe(false);
    expect(c.error()).toBe('');
  });

  it('si falla, la hoja sigue abierta con un mensaje corto', async () => {
    const { c } = await setup(true);
    acceptPolicy.mockRejectedValueOnce(new Error('red'));
    await c.accept();
    expect(c.open()).toBe(true);
    expect(c.error()).toBe('No se pudo guardar. Revisa tu internet.');
    expect(c.busy()).toBe(false);
  });

  it('"Ver" abre /privacidad sin aceptar', async () => {
    const { c, navigate } = await setup(true);
    await c.view();
    expect(navigate).toHaveBeenCalledWith('/privacidad');
    expect(acceptPolicy).not.toHaveBeenCalled();
    expect(c.open()).toBe(false);
    await c.check();
    expect(c.open()).toBe(true);
  });

  it('no envía dos veces mientras espera', async () => {
    const { c } = await setup(true);
    let release!: (v: string) => void;
    acceptPolicy.mockImplementationOnce(() => new Promise<string>((r) => (release = r)));
    const first = c.accept();
    await c.accept();
    release('x');
    await first;
    expect(acceptPolicy).toHaveBeenCalledTimes(1);
  });
});
