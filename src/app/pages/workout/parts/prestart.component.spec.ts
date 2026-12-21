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
  function mount(opts: { resumeAt?: number } = {}, fitFn = () => fit()) {
    TestBed.configureTestingModule({ providers: [provideRouter([]), trainingModeProvider('avanzado')] });
    const f = TestBed.createComponent(PrestartComponent);
    f.componentRef.setInput('dayName', 'Día 1 · Pecho');
    f.componentRef.setInput('rows', [{ name: 'Press de banca', detail: '4 series de 8-10' }]);
    f.componentRef.setInput('trainingMinutes', 70);
    f.componentRef.setInput('mobility', mobilityFor([], new Map(), { injuries: [] }));
    f.componentRef.setInput('fitFn', fitFn);
    if (opts.resumeAt !== undefined) f.componentRef.setInput('resumeAt', opts.resumeAt);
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

  describe('movilidad guiada', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    const total = (f: { componentInstance: PrestartComponent }) =>
      f.componentInstance.mobility().blocks.reduce((n, b) => n + b.steps.length, 0);

    it('un movimiento por pantalla: intro, Empezar, pausa corta con el que viene y progreso "1 de N"', () => {
      const { f, el, click } = mount();
      click('Seguir con la movilidad');
      expect(el.textContent).toContain('Movilidad');
      expect(el.textContent).toContain(f.componentInstance.mobility().intro.recommendation);
      click('Empezar');
      const first = f.componentInstance.steps()[0];
      expect(el.textContent).toContain(`1 de ${total(f)}`);
      expect(el.textContent).toContain(first.name);
      expect(f.componentInstance.mPhase()).toBe('gap');
      // al acabar la pausa corta empieza el movimiento solo
      vi.advanceTimersByTime(12_000);
      f.detectChanges();
      expect(f.componentInstance.mPhase()).toBe('doing');
    });

    it('movimiento por tiempo: cuenta regresiva y avanza solo al siguiente', () => {
      const { f, el, click } = mount();
      click('Seguir con la movilidad');
      click('Empezar');
      click('Empezar ya');
      expect(f.componentInstance.dose().kind).toBe('time'); // el primero es "60-90 s"
      expect(f.componentInstance.timeLeft()).toBe(90);
      expect(el.querySelector('[role="timer"]')?.textContent).toContain('1:30');
      vi.advanceTimersByTime(91_000);
      f.detectChanges();
      expect(f.componentInstance.stepIdx()).toBe(1);
      expect(f.componentInstance.mPhase()).toBe('gap');
      expect(el.textContent).toContain(`2 de ${total(f)}`);
    });

    it('movimiento por repeticiones: meta en palabras y botón Listo, sin "reps"', () => {
      const { f, el, click } = mount();
      click('Seguir con la movilidad');
      click('Empezar');
      click('Saltar este');
      click('Empezar ya');
      expect(f.componentInstance.dose().kind).toBe('reps');
      expect(el.textContent).toMatch(/\d+ repeticiones|\d+ por /);
      expect(el.textContent).not.toMatch(/\breps\b/);
      click('Listo');
      expect(f.componentInstance.stepIdx()).toBe(2);
    });

    it('Pausa congela la cuenta y Seguir la retoma', () => {
      const { f, click } = mount();
      click('Seguir con la movilidad');
      click('Empezar');
      click('Empezar ya');
      vi.advanceTimersByTime(10_000);
      click('Pausa');
      const left = f.componentInstance.timeLeft();
      vi.advanceTimersByTime(60_000);
      f.detectChanges();
      expect(f.componentInstance.timeLeft()).toBe(left);
      expect(f.componentInstance.stepIdx()).toBe(0);
      click('Seguir');
      vi.advanceTimersByTime(2_000);
      expect(f.componentInstance.timeLeft()).toBeLessThan(left!);
    });

    it('Saltar este avanza sin esperar y el último lleva a "Todo listo" con movilidad hecha', () => {
      const { f, el, click, ready } = mount();
      click('Seguir con la movilidad');
      click('Empezar');
      for (let i = 0; i < total(f); i++) click('Saltar este');
      expect(f.componentInstance.stage()).toBe('ready');
      expect(el.textContent).toContain('Movilidad hecha.');
      click('Empezar');
      expect(ready).toEqual([{ mobility: 'hecha', availableMinutes: null }]);
    });

    it('anuncia cada movimiento con aria-live polite', () => {
      const { f, el, click } = mount();
      click('Seguir con la movilidad');
      click('Empezar');
      const live = el.querySelector('[aria-live="polite"]');
      expect(live).toBeTruthy();
      expect(live!.textContent).toContain(f.componentInstance.steps()[0].name);
    });

    it('las reglas y la evidencia siguen disponibles plegadas', () => {
      const { el, click } = mount();
      click('Seguir con la movilidad');
      const summaries = [...el.querySelectorAll('details > summary')].map((x) => x.textContent?.trim());
      expect(summaries).toContain('Reglas');
      expect(summaries).toContain('Qué tan seguros estamos');
    });

    it('reporta el movimiento en curso para retomarlo y retoma donde quedó', () => {
      const { f, click } = mount();
      const seen: (number | null)[] = [];
      f.componentInstance.mobilityProgress.subscribe((v) => seen.push(v));
      click('Seguir con la movilidad');
      click('Empezar');
      click('Saltar este');
      click('Saltar este');
      expect(seen).toEqual([0, 1, 2]);
      for (let i = 2; i < total(f); i++) click('Saltar este');
      expect(seen.at(-1)).toBeNull();

      TestBed.resetTestingModule();
      const again = mount({ resumeAt: 3 });
      expect(again.f.componentInstance.stage()).toBe('mobility');
      expect(again.f.componentInstance.stepIdx()).toBe(3);
      expect(again.el.textContent).toContain(`4 de ${total(again.f)}`);
    });

    it('omitir desde cualquier movimiento conserva el aviso de responsabilidad', () => {
      const { el, click, ready } = mount();
      click('Seguir con la movilidad');
      click('Empezar');
      click('Omitir la movilidad');
      expect(el.querySelector('[role="alert"]')?.textContent).toMatch(/bajo tu responsabilidad/);
      click('Omito la movilidad bajo mi responsabilidad');
      click('Empezar');
      expect(ready).toEqual([{ mobility: 'omitida', availableMinutes: null }]);
    });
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
