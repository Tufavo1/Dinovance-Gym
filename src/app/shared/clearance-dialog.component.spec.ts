import { TestBed } from '@angular/core/testing';
import { ModalController } from '@ionic/angular/modal-controller';

import { ClearanceDialogComponent, hasPregnancyReason } from './clearance-dialog.component';

describe('autorización de un ejercicio bloqueado', () => {
  const dismiss = vi.fn();
  function mount(reasons: { kind: string; text: string }[]) {
    TestBed.configureTestingModule({ providers: [{ provide: ModalController, useValue: { dismiss } }] });
    const f = TestBed.createComponent(ClearanceDialogComponent);
    f.componentRef.setInput('exerciseName', 'Sentadilla');
    f.componentRef.setInput('reasons', reasons);
    f.detectChanges();
    return f;
  }
  beforeEach(() => dismiss.mockClear());

  it('reconoce el embarazo entre los motivos', () => {
    expect(hasPregnancyReason([{ kind: 'embarazo', text: 'x' }])).toBe(true);
    expect(hasPregnancyReason([{ kind: 'salud', text: 'x' }])).toBe(false);
  });

  it('lesión o condición: basta la confirmación normal, con el motivo y el aviso de autodeclarada', () => {
    const f = mount([{ kind: 'salud', text: 'No recomendado por tu lesión de hombro' }]);
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('No recomendado por tu lesión de hombro');
    expect(el.textContent).toMatch(/autodeclarada/);
    expect(el.querySelector('ion-checkbox')).toBeNull();
    expect(f.componentInstance.canConfirm()).toBe(true);
    f.componentInstance.confirm();
    expect(dismiss).toHaveBeenCalledWith({ note: '' }, 'confirm');
  });

  it('embarazo: aviso destacado (role=alert) y exige marcar que lo conversó con su profesional', () => {
    const f = mount([{ kind: 'embarazo', text: 'No recomendado durante el embarazo' }]);
    const el = f.nativeElement as HTMLElement;
    const alert = el.querySelector('[role="alert"]');
    expect(alert?.textContent).toMatch(/matrón\/a o médico/);
    expect(alert?.textContent).toMatch(/responsabilidad son tuyas/);
    expect(el.querySelector('ion-checkbox')?.textContent).toContain('Lo conversé con mi profesional de salud');
    expect(f.componentInstance.canConfirm()).toBe(false);
    f.componentInstance.confirm();
    expect(dismiss).not.toHaveBeenCalled();
    f.componentInstance.talked.set(true);
    expect(f.componentInstance.canConfirm()).toBe(true);
    f.componentInstance.note.set('Lo aprobó mi matrona');
    f.componentInstance.confirm();
    expect(dismiss).toHaveBeenCalledWith({ note: 'Lo aprobó mi matrona' }, 'confirm');
  });
});
