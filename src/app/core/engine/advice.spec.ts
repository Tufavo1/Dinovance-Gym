import { DEFAULT_LOAD_SETTINGS } from '../progression/load-units';
import type { ExerciseSession, ProgressionTarget } from '../progression/progression';
import { adviceFromEngine, engineLevel, type AdviceInput } from './advice';

const TARGET: ProgressionTarget = { sets: 3, repsMin: 8, repsMax: 12, rirMin: 2, rirMax: 3 };

const session = (
  id: string,
  day: number,
  load: number,
  reps: number[],
  rir: number | null = 2,
  unit: ExerciseSession['unit'] = 'kg',
): ExerciseSession => ({
  workoutId: id,
  date: `2026-03-${String(day).padStart(2, '0')}T10:00:00Z`,
  unit,
  sets: reps.map((r, i) => ({ reps: r, load, rir, order: i + 1 })),
});

const input = (sessions: ExerciseSession[], o: Partial<AdviceInput> = {}): AdviceInput => ({
  exerciseId: 'press',
  sessions,
  target: TARGET,
  settings: DEFAULT_LOAD_SETTINGS,
  isolation: false,
  level: 0,
  cautious: false,
  ...o,
});

describe('adviceFromEngine (puente al motor adaptativo)', () => {
  it('sin registros no inventa nada: sin_datos', () => {
    const a = adviceFromEngine(input([]));
    expect(a.action).toBe('sin_datos');
    expect(a.suggestedLoad).toBeNull();
  });

  it('con el rango completo y RIR suficiente sube un salto (nivel 0: 1 sesión)', () => {
    const a = adviceFromEngine(input([session('a', 1, 30, [12, 12, 12])]));
    expect(a.action).toBe('subir');
    expect(a.suggestedLoad).toBe(32.5);
    expect(a.currentLoad).toBe(30);
  });

  it('ADR-003: nivel 1 o más necesita 2 sesiones seguidas', () => {
    const one = adviceFromEngine(input([session('a', 1, 30, [12, 12, 12])], { level: 1 }));
    expect(one.action).not.toBe('subir');
    expect(one.suggestedLoad).toBe(30);
    const two = adviceFromEngine(
      input([session('a', 1, 30, [12, 12, 12]), session('b', 8, 30, [12, 12, 12])], { level: 1 }),
    );
    expect(two.action).toBe('subir');
    expect(two.suggestedLoad).toBe(32.5);
  });

  it('la serie de aproximación más liviana no cuenta como trabajo efectivo', () => {
    const s = session('a', 1, 30, [12, 12, 12]);
    s.sets.unshift({ reps: 12, load: 10, rir: 5, order: 0, kind: 'aproximacion' });
    expect(adviceFromEngine(input([s])).suggestedLoad).toBe(32.5);
  });

  it('al llegar al límite o quedar bajo el mínimo dos sesiones seguidas, no sube (baja o mantiene)', () => {
    const a = adviceFromEngine(input([session('a', 1, 40, [7, 6, 6], 0), session('b', 8, 40, [7, 6, 6], 0)]));
    expect(a.action).not.toBe('subir');
    expect(a.suggestedLoad as number).toBeLessThanOrEqual(40);
  });

  it('cargas asistidas: menos asistencia es más difícil (la propuesta se refleja)', () => {
    const settings = { ...DEFAULT_LOAD_SETTINGS, kind: 'asistido' as const, minIncrement: 5 };
    const a = adviceFromEngine(input([session('a', 1, 40, [12, 12, 12])], { settings }));
    expect(a.action).toBe('subir');
    expect(a.suggestedLoad).toBe(36); // tope del 10 % de la asistencia actual (40 -> 36)
  });

  it('unidad sin salto definido: se mantiene la carga', () => {
    const settings = { ...DEFAULT_LOAD_SETTINGS, unit: 'otro' as const, minIncrement: null };
    const a = adviceFromEngine(input([session('a', 1, 4, [12, 12, 12], 2, 'otro')], { settings }));
    expect(a.suggestedLoad).toBe(4);
    expect(a.action).not.toBe('subir');
  });

  it('respeta el tope de la escala configurada', () => {
    const settings = { ...DEFAULT_LOAD_SETTINGS, unit: 'nivel' as const, scaleMax: 10 };
    const a = adviceFromEngine(input([session('a', 1, 10, [12, 12, 12], 2, 'nivel')], { settings }));
    expect(a.suggestedLoad).toBe(10);
  });

  it('con un plan del motor usa su carga (p. ej. descarga: no sube)', () => {
    const a = adviceFromEngine(input([session('a', 1, 30, [12, 12, 12])]), {
      load: 30,
      decisions: [],
      explanation: ['Semana de descarga: no se sube la carga.'],
    });
    expect(a.suggestedLoad).toBe(30);
    expect(a.reason).toContain('descarga');
  });

  it('marca el estancamiento: 3 sesiones, misma carga, sin sumar repeticiones', () => {
    const s = [session('a', 1, 30, [10, 9, 8]), session('b', 8, 30, [10, 9, 8]), session('c', 15, 30, [10, 9, 8])];
    expect(adviceFromEngine(input(s)).flags).toContain('estancamiento');
  });

  it('engineLevel agrupa el rango declarado', () => {
    expect([engineLevel(0), engineLevel(1), engineLevel(2), engineLevel(3)]).toEqual([0, 1, 2, 2]);
  });
});
