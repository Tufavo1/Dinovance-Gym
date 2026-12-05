import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ExplainComponent } from './explain.component';

@Component({
  imports: [ExplainComponent],
  template: `<app-explain label="¿Por qué?"><p class="contenido">Porque sí.</p></app-explain>`,
})
class HostComponent {}

describe('ExplainComponent', () => {
  function render() {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const toggle = () => el.querySelector<HTMLButtonElement>('button.toggle')!;
    const body = () => el.querySelector<HTMLElement>('.body')!;
    return { fixture, toggle, body };
  }

  it('empieza cerrado: aria-expanded false y contenido oculto', () => {
    const { toggle, body } = render();
    expect(toggle().textContent?.trim()).toBe('¿Por qué?');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(body().hidden).toBe(true);
  });

  it('abre y cierra con el botón, y aria-controls apunta al contenido', () => {
    const { fixture, toggle, body } = render();
    toggle().click();
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(body().hidden).toBe(false);
    expect(body().textContent).toContain('Porque sí.');
    expect(toggle().getAttribute('aria-controls')).toBe(body().id);
    toggle().click();
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(body().hidden).toBe(true);
  });

  it('cada instancia tiene su propio id', () => {
    const a = TestBed.createComponent(ExplainComponent).componentInstance;
    const b = TestBed.createComponent(ExplainComponent).componentInstance;
    expect(a.id).not.toBe(b.id);
  });
});
