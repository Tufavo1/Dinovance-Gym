import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { mobilityFor } from '../../../core/training/mobility';
import type { FitResult } from '../../../core/training/time-fit';
import { trainingModeProvider } from '../../../shared/testing/training-mode.fake';
import { PrestartComponent, type PrestartDone } from './prestart.component';

const fit = (over: Partial<FitResult> = {}): FitResult => ({
  items: [],
  removed: ['Curl'],
  reducedSets: [],
  estimatedMinutes: 40,
  fits: true,
  explanation: ['Se descuentan 11 min de movilidad: esa parte no se recorta.', 'Se quita Curl.'],
  ...over,
});

describe('PrestartComponent (antes de ▶ Empezar)', () => {
  function mount(fitFn = () => fit()) {
    TestBed.configureTestingModule({ providers: [provideRouter([]), trainingModeProvider('avanzado')] });
    const f = TestBed.createComponent(PrestartComponent);
    f.componentRef.setInput('dayName', 'Día 1 · Pecho');
    f.componentRef.setInput('rows', [{ name: 'Press de banca', detail: '4 series de 8-10' }]);
    f.componentRef.setInput('trainingMinutes', 70);
    f.componentRef.setInput('mobility', mobilityFor([], new Map(), { injuries: [] }));
    f.componentRef.setInput('fitFn', fitFn);
    const ready: PrestartDone[] = [];
    const fits: (FitResult | null)[] = [];
    f.componentInstance.ready.subscribe((d) => ready.push(d));
    f.componentInstance.fit.subscribe((d) => fits.push(d));
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const click = (text: string) => {
      const b = [...el.querySelectorAll<HTMLElement>('ion-button')].find(
        (x) => x.textContent?.includes(text) || x.getAttribute('aria-label')?.includes(text),
      );
      expect(b, `botón "${text}"`).toBeTruthy();
      b!.click();
      f.detectChanges();
    };
    return { f, el, click, ready, fits };
  }

  it('el resumen incluye la movilidad en el tiempo y no recorta nada por defecto', () => {
    const { f, el, fits } = mount();
    const total = Math.round(70 + f.componentInstance.mobility().minutes);
    expect(el.textContent).toContain(`unos ${total} min`);
    expect(el.textContent).toContain('Press de banca');
    expect(fits).toEqual([]);
  });

  it('"Hoy tengo menos tiempo": muestra qué se recorta y solo lo aplica si se confirma', () => {
    const { f, el, click, fits } = mount();
    click('Hoy tengo menos tiempo');
    expect(el.textContent).toContain('Qué se recorta');
    expect(el.textContent).toContain('Se quita Curl.');
    expect(fits).toEqual([]);
    click('Aplicar este ajuste');
    expect(fits).toHaveLength(1);
    expect(el.textContent).toContain('Ajustado para 60 min');
    click('Volver al día completo');
    expect(fits).toEqual([expect.anything(), null]);
    expect(f.componentInstance.fitApplied()).toBeNull();
  });

  it('movilidad hecha: recorre los bloques, termina y ▶ Empezar guarda "hecha" sin minutos', () => {
    const { f, el, click, ready } = mount();
    click('Seguir con la movilidad');
    const blocks = f.componentInstance.mobility().blocks.length;
    expect(el.textContent).toMatch(new RegExp(`Bloque 1 de ${blocks}`));
    for (let i = 0; i < blocks - 1; i++) click('Siguiente bloque');
    expect(el.textContent).toContain('series de aproximación');
    click('Terminé la movilidad');
    click('Empezar');
    expect(ready).toEqual([{ mobility: 'hecha', availableMinutes: null }]);
    expect(f.componentInstance.stage()).toBe('ready');
  });

  it('omitir pide confirmación explícita y se guarda como "omitida"', () => {
    const { el, click, ready } = mount();
    click('Seguir con la movilidad');
    click('Omitir la movilidad');
    expect(el.querySelector('[role="alert"]')?.textContent).toMatch(/bajo tu responsabilidad/);
    expect(ready).toEqual([]);
    click('Omito la movilidad bajo mi responsabilidad');
    click('Empezar');
    expect(ready).toEqual([{ mobility: 'omitida', availableMinutes: null }]);
  });

  it('con tiempo recortado guarda los minutos elegidos', () => {
    const { el, click, ready } = mount();
    click('Hoy tengo menos tiempo');
    click('Aplicar este ajuste');
    click('Seguir con la movilidad');
    click('Omitir la movilidad');
    click('Omito la movilidad bajo mi responsabilidad');
    click('Empezar');
    expect(ready[0].availableMinutes).toBe(60);
    expect(el).toBeTruthy();
  });
});
