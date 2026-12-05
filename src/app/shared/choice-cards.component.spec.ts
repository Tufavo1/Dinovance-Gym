import { TestBed } from '@angular/core/testing';

import { ChoiceCardsComponent } from './choice-cards.component';

describe('ChoiceCardsComponent', () => {
  function setup(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(ChoiceCardsComponent);
    fixture.componentRef.setInput('legend', 'Pregunta');
    fixture.componentRef.setInput('options', [
      { value: 'a', label: 'Uno' },
      { value: 'b', label: 'Dos', hint: 'Ayuda' },
    ]);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return fixture;
  }

  it('una respuesta: radios con nombre compartido y la opción elegida marcada', () => {
    const el: HTMLElement = setup({ value: 'b' }).nativeElement;
    const radios = Array.from(el.querySelectorAll<HTMLInputElement>('input[type=radio]'));
    expect(radios.length).toBe(2);
    expect(new Set(radios.map((r) => r.name)).size).toBe(1);
    expect(radios.map((r) => r.checked)).toEqual([false, true]);
    expect(el.querySelector('legend')?.textContent).toContain('Pregunta');
  });

  it('varias respuestas: casillas y emite lo elegido', () => {
    const f = setup({ value: ['a'], multiple: true });
    const emitted: { value: string; checked: boolean }[] = [];
    f.componentInstance.choose.subscribe((e) => emitted.push(e));
    const boxes = Array.from(
      (f.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>('input[type=checkbox]'),
    );
    expect(boxes.map((b) => b.checked)).toEqual([true, false]);
    boxes[1].checked = true;
    boxes[1].dispatchEvent(new Event('change'));
    expect(emitted).toEqual([{ value: 'b', checked: true }]);
  });

  it('el error se anuncia y queda asociado al grupo con aria-describedby', () => {
    const el: HTMLElement = setup({ error: 'Elige una opción.', errorId: 'err-x' }).nativeElement;
    const msg = el.querySelector('#err-x');
    expect(msg?.getAttribute('role')).toBe('alert');
    expect(msg?.textContent).toContain('Elige una opción.');
    const group = el.querySelector('fieldset');
    expect(group?.getAttribute('aria-describedby')).toContain('err-x');
    expect(group?.getAttribute('aria-invalid')).toBe('true');
  });
});
