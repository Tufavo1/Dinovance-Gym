import { describe, expect, it } from 'vitest';

import { adaptNextSession, type AdaptCtx, type ExerciseSessionLog } from '../adaptation/analyze';
import { applyDecisions, type ExerciseState } from '../engine/next-session';
import type { PlanItem } from '../manual/manual-plan';
import { defaultRirFor, effectiveRir } from '../manual/manual-prescription';
import type { Exercise, HealthProfile } from '../models';
import type { WeekPlan } from '../planning/mesocycle';
import { DEFAULT_LOAD_SETTINGS } from '../progression/load-units';
import {
  recommendProgression,
  type ExerciseSession,
  type ProgressionAction,
  type ProgressionTarget,
} from '../progression/progression';
import { buildAthleteProfile } from '../routine/athlete-profile';
import {
  DROP_LABEL_BASIC,
  EFFORT_OPTIONS,
  FACE_OPTIONS,
  LOAD_CUE_LABELS,
  effortFromRir,
  effortLabel,
  faceFromSrpe,
  isTrainingMode,
  loadCue,
  loadCueFromDelta,
  manualItemForMode,
  proposeMode,
  rirFromEffort,
  srpeFromFace,
  toManualExerciseForMode,
  visibilityFor,
  type Effort,
} from './training-mode';

describe('proposeMode (experiencia del cuestionario -> modo)', () => {
  it.each([
    ['nunca', 'basico'],
    ['principiante', 'basico'],
    ['intermedio', 'avanzado'],
    ['avanzado', 'avanzado'],
    [null, 'basico'],
    [undefined, 'basico'],
    ['', 'basico'],
    ['otra-cosa', 'basico'],
  ])('%s -> %s', (exp, mode) => {
    expect(proposeMode(exp)).toBe(mode);
  });

  it('isTrainingMode solo acepta los dos modos', () => {
    expect(isTrainingMode('basico')).toBe(true);
    expect(isTrainingMode('avanzado')).toBe(true);
    expect(isTrainingMode('experto')).toBe(false);
    expect(isTrainingMode(null)).toBe(false);
  });
});

describe('visibilidad por modo', () => {
  it('avanzado muestra todo; básico simplifica', () => {
    const a = visibilityFor('avanzado');
    expect(a).toMatchObject({
      showRir: true,
      showRpe: true,
      showOneRm: true,
      showSetKinds: true,
      showLoadPct: true,
      showWeeklyVolume: true,
      showFullReport: true,
      effortInput: 'rir',
      sessionFeel: 'scale',
      manualAdvancedFields: true,
      ownExerciseFullForm: true,
      loadAdvice: 'detail',
    });
    const b = visibilityFor('basico');
    expect(b).toMatchObject({
      showRir: false,
      showRpe: false,
      showOneRm: false,
      showSetKinds: false,
      showLoadPct: false,
      showWeeklyVolume: false,
      showFullReport: false,
      effortInput: 'simple',
      sessionFeel: 'faces',
      manualAdvancedFields: false,
      ownExerciseFullForm: false,
      loadAdvice: 'cue',
    });
  });

  it('devuelve copias: modificar una no afecta a la siguiente', () => {
    const a = visibilityFor('basico');
    a.showRir = true;
    expect(visibilityFor('basico').showRir).toBe(false);
  });
});

describe('esfuerzo simple -> RIR', () => {
  it('Fácil 4, Justo 2, Al límite 0, con sus etiquetas', () => {
    expect(rirFromEffort('facil')).toBe(4);
    expect(rirFromEffort('justo')).toBe(2);
    expect(rirFromEffort('limite')).toBe(0);
    expect(EFFORT_OPTIONS.map((o) => [o.value, o.label, o.rir])).toEqual([
      ['facil', 'Fácil', 4],
      ['justo', 'Justo', 2],
      ['limite', 'Al límite', 0],
    ]);
    expect(effortLabel('limite')).toBe('Al límite');
  });

  it('effortFromRir agrupa un RIR ya registrado y es coherente con rirFromEffort', () => {
    expect([0, 1, 2, 3, 4].map(effortFromRir)).toEqual(['limite', 'justo', 'justo', 'facil', 'facil']);
    for (const o of EFFORT_OPTIONS) expect(effortFromRir(rirFromEffort(o.value))).toBe(o.value);
  });
});

describe('5 caritas -> sRPE (1-10)', () => {
  it('tabla pareja 1->2, 2->4, 3->6, 4->8, 5->10', () => {
    expect(FACE_OPTIONS.map((f) => [f.value, f.srpe])).toEqual([
      [1, 2],
      [2, 4],
      [3, 6],
      [4, 8],
      [5, 10],
    ]);
    expect([1, 2, 3, 4, 5].map(srpeFromFace)).toEqual([2, 4, 6, 8, 10]);
  });

  it('cada valor es un sRPE válido para la base (entero 1-10)', () => {
    for (const f of FACE_OPTIONS) {
      expect(Number.isInteger(f.srpe)).toBe(true);
      expect(f.srpe).toBeGreaterThanOrEqual(1);
      expect(f.srpe).toBeLessThanOrEqual(10);
    }
  });

  it('carita no válida lanza error', () => {
    expect(() => srpeFromFace(0)).toThrow(RangeError);
    expect(() => srpeFromFace(6)).toThrow(RangeError);
  });

  it('faceFromSrpe muestra un sRPE registrado en cualquier modo', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(faceFromSrpe)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
    expect(faceFromSrpe(null)).toBeNull();
    expect(faceFromSrpe(0)).toBeNull();
    expect(faceFromSrpe(11)).toBeNull();
    expect(faceFromSrpe(5.5)).toBeNull();
    for (const f of FACE_OPTIONS) expect(faceFromSrpe(f.srpe)).toBe(f.value);
  });
});

describe('indicación de carga sin porcentajes', () => {
  const adv = (action: ProgressionAction) => ({ action });
  it('progresión -> sube / mantén / baja', () => {
    expect(loadCue(adv('subir'))).toBe('sube');
    expect(loadCue(adv('mantener'))).toBe('mantén');
    expect(loadCue(adv('bajar'))).toBe('baja');
    expect(loadCue(adv('progresar_reps'))).toBe('mantén');
    expect(loadCue(adv('sin_datos'))).toBeNull();
    expect(loadCue(null)).toBeNull();
  });

  it('las etiquetas no contienen números ni %', () => {
    for (const t of Object.values(LOAD_CUE_LABELS)) expect(t).not.toMatch(/[\d%]/);
  });

  it('ajuste entre series: respeta el sentido del contrapeso', () => {
    expect(loadCueFromDelta(2.5, 'total')).toBe('sube');
    expect(loadCueFromDelta(-2.5, 'mancuerna')).toBe('baja');
    expect(loadCueFromDelta(0, 'total')).toBe('mantén');
    // Asistido: sumar contrapeso es ayudar más = bajar la carga real.
    expect(loadCueFromDelta(5, 'contrapeso')).toBe('baja');
    expect(loadCueFromDelta(-5, 'contrapeso')).toBe('sube');
  });

  it('la etiqueta del drop set en básico', () => {
    expect(DROP_LABEL_BASIC).toBe('Serie extra: baja el peso y sigue sin descanso');
  });
});

describe('creador manual por modo', () => {
  const ex = (name: string, primary: string[]): Exercise => ({
    id: name,
    name,
    category: 'strength',
    level: 'beginner',
    force_type: 'push',
    mechanic: 'isolation',
    equipment: 'machine',
    primary_muscles: primary,
    secondary_muscles: [],
    instructions: [],
    images: [],
  });
  const item = (o: Partial<PlanItem> = {}): PlanItem => ({
    exercise: ex('Butterfly', ['chest']),
    sets: 3,
    reps_min: 8,
    reps_max: 12,
    rest_seconds: 90,
    notes: null,
    recommended: { sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 90 },
    ...o,
  });
  const athlete = buildAthleteProfile(
    {
      experience: 'principiante',
      days_per_week: 3,
      session_minutes: 60,
      goal: 'ganar_musculo',
      training_styles: ['musculacion'],
      last_trained: 'actualmente',
    } as HealthProfile,
    [],
    30,
    null,
  );

  it('básico: fuerza drop false y rir null; avanzado no toca el ejercicio', () => {
    const chosen = item({ rir: 0, drop: true });
    expect(manualItemForMode('basico', chosen)).toMatchObject({ rir: null, drop: false });
    expect(manualItemForMode('avanzado', chosen)).toBe(chosen);
  });

  it('básico: aunque llegue un RIR o un drop, se guarda el RIR del generador y sin drop set', () => {
    const out = toManualExerciseForMode('basico', item({ rir: 0, drop: true }), athlete);
    const auto = defaultRirFor(item(), athlete);
    expect(auto).not.toBeNull();
    expect(out.set_plan!.some((s) => s.kind === 'drop')).toBe(false);
    expect(out.set_plan!.every((s) => s.rir === auto)).toBe(true);
    // Igual que si la persona no hubiera elegido nada en el creador avanzado.
    expect(out).toEqual(toManualExerciseForMode('avanzado', item(), athlete));
    expect(effectiveRir(manualItemForMode('basico', item({ rir: 0 })), athlete)).toBe(auto);
  });

  it('avanzado conserva el RIR y el drop elegidos', () => {
    const out = toManualExerciseForMode('avanzado', item({ rir: 0, drop: true }), athlete);
    expect(out.set_plan!.some((s) => s.kind === 'drop')).toBe(true);
    expect(out.set_plan![0]!.rir).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Equivalencia: registrar con Fácil / Justo / Al límite produce lo mismo que ingresar el RIR a mano.
// ---------------------------------------------------------------------------------------------
describe('equivalencia del esfuerzo simple con el RIR numérico', () => {
  const PATTERNS: Effort[][] = [
    ['facil', 'facil', 'facil'],
    ['justo', 'justo', 'justo'],
    ['limite', 'limite', 'limite'],
    ['facil', 'justo', 'limite'],
    ['justo', 'justo', 'limite'],
  ];
  const toRir = (p: Effort[]) => p.map(rirFromEffort);
  const REPS = [
    [12, 12, 12],
    [10, 9, 8],
    [8, 8, 7],
  ];
  const TARGET_LOG: ExerciseSessionLog['target'] = { reps: [8, 12], rir: [2, 3], sets: 3, rest_sec: 90 };
  const ACTX: AdaptCtx = { increment: 2.5, cautious: false, level: 1, exercise_areas: [] };

  const logWith = (rirs: (number | null)[], reps: number[], i: number): ExerciseSessionLog => ({
    session_id: `s${i}`,
    date: `2026-03-${String(i).padStart(2, '0')}`,
    exercise_id: 'press-banca',
    target: TARGET_LOG,
    sets: reps.map((r, k) => ({ load: 30, reps: r, rir: rirs[k], kind: 'efectiva' as const })),
  });

  it('adaptNextSession, applyDecisions y recommendProgression dan resultados idénticos', () => {
    const state: ExerciseState = {
      exercise_id: 'press-banca',
      load: 30,
      sets: 4,
      base_sets: 4,
      reps: [8, 12],
      rir: [2, 3],
      rest_sec: 90,
      increment: 2.5,
    };
    const week: WeekPlan = {
      week: 3,
      phase: 'acumulacion',
      volume_delta_sets: 0,
      rir_offset: 0,
      volume_factor: 1,
      rule: 'M2',
      justification: 'semana 3',
      evidence: ['R-01'],
    };
    const ptarget: ProgressionTarget = { sets: 3, repsMin: 8, repsMax: 12, rirMin: 2, rirMax: 3 };
    let checked = 0;
    for (const pat of PATTERNS) {
      for (const reps of REPS) {
        // Dos sesiones seguidas con el mismo patrón de esfuerzo.
        const viaButtons = [logWith(toRir(pat), reps, 1), logWith(toRir(pat), reps, 2)];
        const byHand = [
          logWith(
            pat.map((e) => ({ facil: 4, justo: 2, limite: 0 })[e]),
            reps,
            1,
          ),
          logWith(
            pat.map((e) => ({ facil: 4, justo: 2, limite: 0 })[e]),
            reps,
            2,
          ),
        ];
        expect(viaButtons).toEqual(byHand);

        const dA = adaptNextSession(viaButtons, [{}, {}], ACTX);
        const dB = adaptNextSession(byHand, [{}, {}], ACTX);
        expect(dA).toEqual(dB);
        expect(applyDecisions(state, dA, week, { cautious: false, level: 1 })).toEqual(
          applyDecisions(state, dB, week, { cautious: false, level: 1 }),
        );

        const sessions = (rirs: number[]): ExerciseSession[] =>
          [1, 2].map((n) => ({
            workoutId: `w${n}`,
            date: new Date(2026, 0, n * 7).toISOString(),
            unit: 'kg' as const,
            sets: reps.map((r, k) => ({ reps: r, load: 30, rir: rirs[k] })),
          }));
        const run = (rirs: number[]) =>
          recommendProgression({
            target: ptarget,
            settings: { ...DEFAULT_LOAD_SETTINGS },
            isolation: false,
            sessions: sessions(rirs),
          });
        expect(run(toRir(pat))).toEqual(run(pat.map((e) => ({ facil: 4, justo: 2, limite: 0 })[e])));
        checked++;
      }
    }
    expect(checked).toBe(PATTERNS.length * REPS.length);
  });

  it('los tres valores producen decisiones distintas entre sí (la prueba no es trivial)', () => {
    const decisionFor = (e: Effort) =>
      adaptNextSession(
        [logWith(toRir([e, e, e]), [12, 12, 12], 1), logWith(toRir([e, e, e]), [12, 12, 12], 2)],
        [{}, {}],
        ACTX,
      )
        .map((d) => d.kind)
        .join(',');
    const kinds = new Set((['facil', 'justo', 'limite'] as Effort[]).map(decisionFor));
    expect(kinds.size).toBeGreaterThan(1);
  });
});
