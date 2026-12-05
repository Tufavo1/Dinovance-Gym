import { TestBed } from '@angular/core/testing';

import { SegmentProgressComponent } from './segment-progress.component';

describe('SegmentProgressComponent', () => {
  function render(total: number, current: number, complete = false) {
    const fixture = TestBed.createComponent(SegmentProgressComponent);
    fixture.componentRef.setInput('total', total);
    fixture.componentRef.setInput('current', current);
    fixture.componentRef.setInput('complete', complete);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const state = (s: Element) =>
      s.classList.contains('done') ? 'done' : s.classList.contains('now') ? 'now' : 'todo';
    return { fixture, el, states: () => Array.from(el.querySelectorAll('.seg')).map(state) };
  }

  it('dibuja un segmento por ejercicio', () => {
    expect(render(6, 0).states().length).toBe(6);
    expect(render(1, 0).states().length).toBe(1);
  });

  it('marca hechos, actual y pendientes', () => {
    expect(render(5, 2).states()).toEqual(['done', 'done', 'now', 'todo', 'todo']);
  });

  it('con complete todos quedan llenos', () => {
    expect(render(4, 3, true).states()).toEqual(['done', 'done', 'done', 'done']);
  });

  it('sin ejercicios no dibuja nada, ni con total negativo', () => {
    expect(render(0, 0).states()).toEqual([]);
    expect(render(-2, 0).states()).toEqual([]);
  });

  it('es decorativa: el progreso se anuncia en el título, no aquí', () => {
    const { el } = render(3, 1);
    expect(el.querySelector('.bar')!.getAttribute('aria-hidden')).toBe('true');
  });
});
