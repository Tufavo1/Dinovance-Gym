import { TestBed } from '@angular/core/testing';

import { DEFAULT_LOAD_SETTINGS } from '../core/progression/load-units';
import { LoadInputComponent } from './load-input.component';

describe('LoadInputComponent', () => {
  function setup(value: number | null) {
    const fixture = TestBed.createComponent(LoadInputComponent);
    fixture.componentRef.setInput('value', value);
    fixture.componentRef.setInput('settings', DEFAULT_LOAD_SETTINGS);
    fixture.detectChanges();
    const emitted: (number | null)[] = [];
    // Como el padre real: el valor emitido vuelve a entrar por la entrada.
    fixture.componentInstance.valueChange.subscribe((v) => {
      emitted.push(v);
      fixture.componentRef.setInput('value', v);
    });
    const el: HTMLElement = fixture.nativeElement;
    const input = el.querySelector('input') as HTMLInputElement;
    const type = (text: string) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    const blur = () => {
      input.dispatchEvent(new Event('blur'));
      fixture.detectChanges();
    };
    return { fixture, el, input, type, blur, emitted };
  }

  it('teclear "12,5" tecla a tecla conserva el texto y termina emitiendo 12,5', () => {
    const { input, type, emitted } = setup(null);
    for (const t of ['1', '12', '12,', '12,5']) {
      type(t);
      expect(input.value).toBe(t);
    }
    expect(emitted).toEqual([1, 12, 12.5]);
  });

  it('acepta el punto como separador y estados intermedios sin avisar', () => {
    const { el, input, type, emitted } = setup(null);
    for (const t of ['7', '7.', '7.2', '7.25']) type(t);
    expect(input.value).toBe('7.25');
    expect(emitted[emitted.length - 1]).toBe(7.25);
    expect(el.querySelector('[role=status]')).toBeNull();
  });

  it('vaciar el campo emite null (borrar la carga a propósito)', () => {
    const { type, emitted } = setup(10);
    type('');
    expect(emitted).toEqual([null]);
  });

  it('valor inválido: avisa, no emite y al salir conserva el último valor válido', () => {
    const { el, input, type, blur, emitted } = setup(12.5);
    for (const bad of ['-5', '1e3', '2500', '12,567']) {
      type(bad);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(el.querySelector('[role=status]')?.textContent).toContain('Valor no válido');
    }
    expect(emitted).toEqual([]);
    blur();
    expect(input.value).toBe('12,5');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(el.querySelector('[role=status]')).toBeNull();
  });

  it('al salir normaliza el texto ("12," vuelve al último valor emitido)', () => {
    const { input, type, blur } = setup(null);
    type('12');
    type('12,');
    blur();
    expect(input.value).toBe('12');
  });

  it('2500 tecleado dígito a dígito conserva el último valor válido (250) y avisa', () => {
    const { input, type, blur, emitted } = setup(null);
    for (const t of ['2', '25', '250', '2500']) type(t);
    expect(emitted).toEqual([2, 25, 250]);
    blur();
    expect(input.value).toBe('250');
  });
});
