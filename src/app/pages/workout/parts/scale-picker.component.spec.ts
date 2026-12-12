import { TestBed } from '@angular/core/testing';

import { ScalePickerComponent } from './scale-picker.component';

describe('ScalePickerComponent', () => {
  function render(inputs: Record<string, unknown> = {}) {
    const fixture = TestBed.createComponent(ScalePickerComponent);
    const base = { values: [1, 2, 3, 4, 5], label: '¿Cómo te sentiste?', ...inputs };
    for (const [k, v] of Object.entries(base)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    const picked: (number | null)[] = [];
    fixture.componentInstance.picked.subscribe((v) => picked.push(v));
    const el = fixture.nativeElement as HTMLElement;
    const dots = () => Array.from(el.querySelectorAll<HTMLButtonElement>('button.dot'));
    return { fixture, el, dots, picked };
  }

  it('es un radiogroup con nombre accesible y un botón por valor', () => {
    const { el, dots } = render();
    const group = el.querySelector('[role="radiogroup"]')!;
    expect(group.getAttribute('aria-label')).toBe('¿Cómo te sentiste?');
    expect(dots().map((d) => d.textContent?.trim())).toEqual(['1', '2', '3', '4', '5']);
    expect(dots().every((d) => d.getAttribute('role') === 'radio')).toBe(true);
  });

  it('el nombre del grupo incluye el significado de los extremos', () => {
    const { el } = render({ values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], low: 'No me gustó', high: 'Excelente' });
    expect(el.querySelector('[role="radiogroup"]')!.getAttribute('aria-label')).toBe(
      '¿Cómo te sentiste?, de 1 (No me gustó) a 10 (Excelente)',
    );
  });

  it('marca el valor elegido con aria-checked y lo hace tabulable', () => {
    const { dots } = render({ value: 3 });
    expect(dots().map((d) => d.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true', 'false', 'false']);
    expect(dots().map((d) => d.getAttribute('tabindex'))).toEqual(['-1', '-1', '0', '-1', '-1']);
  });

  it('sin valor, el primero recibe el Tab', () => {
    const { dots } = render();
    expect(dots().map((d) => d.getAttribute('tabindex'))).toEqual(['0', '-1', '-1', '-1', '-1']);
  });

  it('emite el número de la escala sin cambiarla (también con una escala de 0 a 10)', () => {
    const a = render();
    a.dots()[3].click();
    expect(a.picked).toEqual([4]);
    const b = render({ values: [0, 5, 10], columns: 3 });
    b.dots()[0].click();
    b.dots()[2].click();
    expect(b.picked).toEqual([0, 10]);
  });

  it('volver a tocar el valor activo no lo borra si no es clearable', () => {
    const { dots, picked } = render({ value: 2 });
    dots()[1].click();
    expect(picked).toEqual([2]);
  });

  it('con clearable, volver a tocar el valor activo emite null', () => {
    const { dots, picked } = render({ value: 2, clearable: true });
    dots()[1].click();
    dots()[2].click();
    expect(picked).toEqual([null, 3]);
  });

  it('las flechas mueven y eligen, sin salirse de los extremos', () => {
    const { dots, picked } = render({ value: 1 });
    const press = (i: number, key: string) =>
      dots()[i].dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
    press(0, 'ArrowRight');
    press(0, 'ArrowLeft');
    press(4, 'ArrowRight');
    press(2, 'Home');
    press(2, 'End');
    expect(picked).toEqual([2, 1, 5, 1, 5]);
  });

  it('ArrowDown y ArrowUp saltan una fila según las columnas', () => {
    const { dots, picked } = render({ values: [1, 2, 3, 4, 5, 6], columns: 3 });
    const press = (i: number, key: string) =>
      dots()[i].dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }));
    press(0, 'ArrowDown');
    press(4, 'ArrowUp');
    expect(picked).toEqual([4, 2]);
  });

  it('otras teclas no emiten nada', () => {
    const { dots, picked } = render();
    dots()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'a', cancelable: true }));
    expect(picked).toEqual([]);
  });

  it('las etiquetas de los extremos se muestran', () => {
    const { el } = render({ low: 'Muy mal', high: 'Excelente' });
    const ends = el.querySelector('.ends')!.textContent!;
    expect(ends).toContain('Muy mal');
    expect(ends).toContain('Excelente');
  });
});
