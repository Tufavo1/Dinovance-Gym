/**
 * PRUEBAS DE PROPIEDADES del generador (paso RED del motor adaptativo).
 *
 * Usan solo la API pública (`generateRoutine`) y perfiles 100 % sintéticos. Los oráculos de
 * seguridad, equipo y volumen se definen AQUÍ, independientes del generador: si el generador
 * cambia sus tablas, estos oráculos no cambian con él. Varias propiedades describen
 * comportamiento aún no implementado (P4 parcial, P7, P9, P11-P13): deben fallar hasta entonces.
 */
import type { Exercise } from '../models';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from '../testing/synthetic-catalog';
import { SYNTHETIC_PROFILES, type SyntheticProfile } from '../testing/synthetic-profiles';
import { validatePlan } from '../safety/validate';
import { generateRoutine, type GeneratedExercise, type GeneratedRoutine, type GeneratorInput } from './generator';

// ---------------------------------------------------------------- utilidades

const BY_ID = new Map(SYNTHETIC_CATALOG.map((e) => [e.id, e]));
const byId = (id: string): Exercise => {
  const e = BY_ID.get(id);
  if (!e) throw new Error(`Ejercicio fuera del catálogo sintético: ${id}`);
  return e;
};
const isStrength = (e: Exercise) => e.category !== 'stretching' && e.category !== 'cardio';

function inputFor(p: SyntheticProfile, over: Partial<GeneratorInput> = {}): GeneratorInput {
  return {
    exercises: SYNTHETIC_CATALOG,
    areaMuscles: SYNTHETIC_AREA_MUSCLES,
    manualContra: [],
    health: p.health,
    injuries: p.injuries,
    place: p.place,
    gear: p.gear,
    age: p.age,
    gender: p.gender,
    seed: 'propiedades',
    history: p.history,
    ...over,
  };
}

const cache = new Map<string, GeneratedRoutine>();
function routineOf(p: SyntheticProfile): GeneratedRoutine {
  let r = cache.get(p.id);
  if (!r) {
    r = generateRoutine(inputFor(p));
    cache.set(p.id, r);
  }
  return r;
}

const allItems = (r: GeneratedRoutine): GeneratedExercise[] => r.days.flatMap((d) => d.exercises);
const strengthItems = (r: GeneratedRoutine): GeneratedExercise[] =>
  allItems(r).filter((i) => isStrength(byId(i.exercise_id)));

/**
 * Registra una prueba por perfil. Si `skipReason` devuelve texto, la prueba se SALTA de forma
 * visible (con el motivo en el título): nunca se omite en silencio.
 */
function forProfiles(
  name: string,
  check: (p: SyntheticProfile, r: GeneratedRoutine) => void,
  skipReason: (p: SyntheticProfile) => string | null = () => null,
  profiles: SyntheticProfile[] = SYNTHETIC_PROFILES,
): void {
  for (const p of profiles) {
    const why = skipReason(p);
    if (why) it.skip(`${name} | ${p.label} [INAPLICABLE: ${why}]`, () => undefined);
    else it(`${name} | ${p.label}`, () => check(p, routineOf(p)));
  }
}

// ---------------------------------------------------------------- oráculo de seguridad (P1)

/** Zona -> músculos de riesgo alto y categorías vetadas. Escrito aquí, no copiado del generador. */
const AREA_ORACLE: Record<string, { muscles: string[]; cats: string[]; names?: RegExp }> = {
  espalda_baja: { muscles: ['lower back'], cats: ['olympic weightlifting', 'powerlifting', 'strongman'] },
  rodilla: { muscles: ['quadriceps'], cats: ['plyometrics', 'olympic weightlifting', 'strongman'] },
  hombro: {
    muscles: ['shoulders'],
    cats: ['olympic weightlifting', 'strongman'],
    names: /overhead|military|push press|handstand/i,
  },
};
const PREGNANCY_CATS = ['plyometrics', 'olympic weightlifting'];

function safetyViolation(p: SyntheticProfile, e: Exercise): string | null {
  const cat = e.category ?? '';
  if (p.tags.includes('cautela') && PREGNANCY_CATS.includes(cat))
    return `categoría ${cat} en embarazo/condición médica`;
  for (const inj of p.injuries) {
    const o = AREA_ORACLE[inj.body_area];
    if (!o) continue;
    if (o.cats.includes(cat)) return `categoría ${cat} con lesión de ${inj.body_area}`;
    if (o.names?.test(e.name)) return `movimiento "${e.name}" con lesión de ${inj.body_area}`;
    if (isStrength(e)) {
      const m = [...e.primary_muscles, ...e.secondary_muscles].find((x) => o.muscles.includes(x));
      if (m) return `músculo ${m} con lesión de ${inj.body_area}`;
    }
  }
  return null;
}

// ---------------------------------------------------------------- oráculo de equipo (P2)

function gearNeeded(e: Exercise): string[] | 'imposible' {
  if (/^(pullups|chin-up)$/i.test(e.name)) return ['barra_dominadas|dominadas_asistidas'];
  if (e.category === 'cardio') return e.equipment === 'machine' ? ['cardio'] : [];
  switch (e.equipment) {
    case 'barbell':
      return ['barra'];
    case 'dumbbell':
      return ['mancuernas'];
    case 'machine':
      return ['maquinas'];
    case 'cable':
      return ['poleas'];
    case null:
    case 'body only':
      return [];
    case 'medicine ball':
      return ['balon_medicinal'];
    default:
      return 'imposible';
  }
}
function equipmentOk(p: SyntheticProfile, e: Exercise): boolean {
  const need = gearNeeded(e);
  if (need === 'imposible') return false;
  return need.every((g) => g.split('|').some((alt) => p.gear.includes(alt)));
}

// ---------------------------------------------------------------- P1 / P2

describe('P1 Seguridad: nada contraindicado por lesión, embarazo o condición médica', () => {
  forProfiles(
    'P1',
    (p, r) => {
      const bad = allItems(r)
        .map((i) => ({ e: byId(i.exercise_id), v: safetyViolation(p, byId(i.exercise_id)) }))
        .filter((x) => x.v);
      expect(bad.map((b) => `${b.e.name}: ${b.v}`)).toEqual([]);
    },
    (p) => (p.injuries.length === 0 && !p.tags.includes('cautela') ? 'sin lesión ni cautela: nada que vetar' : null),
  );
});

describe('P2 Equipamiento: todo ejercicio usa equipo disponible', () => {
  forProfiles('P2', (p, r) => {
    const bad = allItems(r)
      .map((i) => byId(i.exercise_id))
      .filter((e) => !equipmentOk(p, e));
    expect(bad.map((e) => `${e.name} (${e.equipment})`)).toEqual([]);
  });
});

// ---------------------------------------------------------------- P3 volumen

const BIG_GROUPS: Record<string, string[]> = {
  pecho: ['chest'],
  espalda: ['lats', 'middle back'],
  cuadriceps: ['quadriceps'],
  isquios: ['hamstrings'],
  gluteos: ['glutes'],
  hombros: ['shoulders'],
};
/** Series semanales efectivas: directa (músculo primario) = 1, indirecta (secundario) = 0,5. */
function weeklySets(r: GeneratedRoutine, muscles: string[]): number {
  let total = 0;
  for (const i of strengthItems(r)) {
    const e = byId(i.exercise_id);
    if (e.primary_muscles.some((m) => muscles.includes(m))) total += i.sets;
    else if (e.secondary_muscles.some((m) => muscles.includes(m))) total += i.sets * 0.5;
  }
  return total;
}
const VOLUME_RANGE: Record<number, [number, number]> = { 0: [4, 14], 1: [8, 22], 2: [10, 26] };
/** Tolerancia: media serie de redondeo en cada borde (un ejercicio indirecto de 1 serie). */
const VOLUME_TOLERANCE = 0.5;

/** Aviso de volumen que el generador debe emitir cuando no alcanza el mínimo (campo acordado con Opus). */
interface VolumeWarning {
  group: string;
  sets: number;
  min: number;
  reason: 'tiempo' | 'dias' | 'lesion' | 'objetivo';
}
const warningsOf = (r: GeneratedRoutine): VolumeWarning[] =>
  (r as GeneratedRoutine & { volume_warnings?: VolumeWarning[] }).volume_warnings ?? [];

const wantsCardio = (p: SyntheticProfile): boolean =>
  p.health.goal === 'resistencia' ||
  p.health.secondary_goals.includes('resistencia') ||
  p.health.training_styles.includes('cardio');

/** Máximo siempre estricto; mínimo estricto solo con tiempo, días y objetivo que lo permiten. */
function minimumIsStrict(p: SyntheticProfile): boolean {
  return (
    (p.health.days_per_week ?? 3) >= 3 &&
    (p.health.session_minutes ?? 60) >= 60 &&
    p.injuries.length === 0 &&
    !wantsCardio(p) &&
    (p.health.goal === 'ganar_musculo' || p.health.goal === 'fuerza')
  );
}
function reasonCoherent(p: SyntheticProfile, reason: VolumeWarning['reason']): boolean {
  if (reason === 'lesion') return p.injuries.length > 0;
  if (reason === 'dias') return p.health.days_per_week === 2;
  if (reason === 'objetivo') return wantsCardio(p);
  return true;
}

describe('P3 Volumen semanal por grupo grande dentro del rango del nivel', () => {
  forProfiles('P3', (p, r) => {
    const [lo, hi] = p.health.goal === 'resistencia' ? [4, 12] : VOLUME_RANGE[p.level];
    const strict = minimumIsStrict(p);
    const out: string[] = [];
    for (const [group, muscles] of Object.entries(BIG_GROUPS)) {
      const sets = weeklySets(r, muscles);
      // Un grupo sin ninguna serie no se entrena (p. ej. excluido por lesión): fuera de la propiedad.
      if (sets === 0) continue;
      if (sets > hi + VOLUME_TOLERANCE) out.push(`${group}=${sets} supera el máximo ${hi}`);
      if (sets < lo - VOLUME_TOLERANCE) {
        const w = warningsOf(r).find((x) => (x.group === group || muscles.includes(x.group)) && x.sets === sets);
        if (strict) out.push(`${group}=${sets} bajo el mínimo ${lo} (mínimo estricto: no se acepta aviso)`);
        else if (!w) out.push(`${group}=${sets} bajo el mínimo ${lo} sin volume_warning con sets=${sets}`);
        else if (!reasonCoherent(p, w.reason)) out.push(`${group}: razón de aviso incoherente (${w.reason})`);
      }
    }
    expect(out).toEqual([]);
  });
});

describe('P14 Coherencia de las notas con los avisos de volumen', () => {
  const DEFICIT = /d[eé]ficit|volumen (bajo|insuficiente)|por debajo del (m[ií]nimo|rango)|series insuficientes/i;
  forProfiles('P14', (_p, r) => {
    if (warningsOf(r).length > 0) return; // con avisos, la nota de déficit es legítima
    expect(r.notes.filter((n) => DEFICIT.test(n))).toEqual([]);
  });
});

// ---------------------------------------------------------------- P4 cobertura

const COVER: Record<string, (e: Exercise) => boolean> = {
  isquios: (e) => e.primary_muscles.includes('hamstrings'),
  aductores: (e) => e.primary_muscles.includes('adductors'),
  abductores: (e) => e.primary_muscles.includes('abductors'),
  pantorrillas: (e) => e.primary_muscles.includes('calves'),
  'deltoides posterior': (e) => /rear delt|reverse fly|face pull/i.test(e.name),
  core: (e) => e.primary_muscles.includes('abdominals'),
};
const coverSecondary = (key: string, e: Exercise): boolean =>
  key === 'core' && e.secondary_muscles.includes('abdominals');

function maxRankOf(p: SyntheticProfile): number {
  if (p.tags.includes('embarazo')) return 0;
  return p.tags.includes('cautela') ? Math.min(p.level, 1) : p.level;
}
const LEVEL_RANK: Record<string, number> = { beginner: 0, intermediate: 1, expert: 2 };
/** ¿Hay en el catálogo algún ejercicio seguro, con equipo y nivel permitidos, para este objetivo? */
function feasible(p: SyntheticProfile, key: string): boolean {
  return SYNTHETIC_CATALOG.some(
    (e) =>
      isStrength(e) &&
      e.name !== 'Prone Manual Hamstring' &&
      COVER[key](e) &&
      equipmentOk(p, e) &&
      safetyViolation(p, e) === null &&
      (LEVEL_RANK[e.level ?? 'intermediate'] ?? 1) <= maxRankOf(p),
  );
}

describe('P4 Cobertura: grupos accesorios con al menos 2 series semanales', () => {
  for (const key of Object.keys(COVER)) {
    forProfiles(
      `P4 ${key}`,
      (_p, r) => {
        let sets = 0;
        for (const i of strengthItems(r)) {
          const e = byId(i.exercise_id);
          if (COVER[key](e)) sets += i.sets;
          else if (coverSecondary(key, e)) sets += i.sets * 0.5;
        }
        expect(sets).toBeGreaterThanOrEqual(2);
      },
      (p) => {
        if ((p.health.days_per_week ?? 3) < 3) return 'menos de 3 días por semana';
        if (key === 'core' && p.tags.includes('embarazo'))
          return 'en embarazo se evita el trabajo abdominal convencional (decisión de salud, no de cobertura)';
        if (!feasible(p, key)) return 'ningún ejercicio seguro con el equipo y nivel del perfil';
        return null;
      },
    );
  }
});

// ---------------------------------------------------------------- P5 orden

const MAIN_MUSCLES = ['quadriceps', 'chest', 'lats', 'middle back', 'hamstrings', 'glutes', 'shoulders'];
/** Compuesto principal: multiarticular sobre un grupo grande (Face Pull es accesorio de hombro). */
const isMainCompound = (e: Exercise): boolean =>
  isStrength(e) &&
  e.mechanic === 'compound' &&
  e.primary_muscles.some((m) => MAIN_MUSCLES.includes(m)) &&
  !/face pull/i.test(e.name);

describe('P5 Orden: ningún aislamiento antecede a un compuesto principal', () => {
  forProfiles('P5', (_p, r) => {
    const bad: string[] = [];
    for (const d of r.days) {
      const list = d.exercises.map((i) => byId(i.exercise_id)).filter(isStrength);
      list.forEach((e, idx) => {
        if (e.mechanic !== 'isolation') return;
        const later = list.slice(idx + 1).find(isMainCompound);
        if (later) bad.push(`día ${d.day_index}: ${e.name} antes de ${later.name}`);
      });
    }
    expect(bad).toEqual([]);
  });
});

// ---------------------------------------------------------------- P6 determinismo

describe('P6 Determinismo', () => {
  forProfiles('P6', (p, r) => {
    expect(generateRoutine(inputFor(p))).toEqual(r);
  });
});

// ---------------------------------------------------------------- P7 sin estereotipos

describe('P7 Sin estereotipos: el sexo no cambia la rutina', () => {
  forProfiles(
    'P7',
    (p) => {
      const a = generateRoutine(inputFor(p, { gender: 'masculino' }));
      const b = generateRoutine(inputFor(p, { gender: 'femenino' }));
      expect(b.days).toEqual(a.days);
    },
    (p) => (p.tags.includes('embarazo') ? 'el embarazo es incompatible con declararse hombre' : null),
  );
});

// ---------------------------------------------------------------- P8 individualización

const compounds = (r: GeneratedRoutine): GeneratedExercise[] =>
  strengthItems(r).filter((i) => isMainCompound(byId(i.exercise_id)));
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);

describe('P8 Individualización', () => {
  const generalLevels = SYNTHETIC_PROFILES.filter((p) => /^synthetic-0[123]-/.test(p.id));
  for (const p of generalLevels) {
    it(`P8a fuerza vs hipertrofia difieren en repeticiones de los principales | ${p.label}`, () => {
      const hyp = generateRoutine(inputFor(p));
      const str = generateRoutine(
        inputFor({ ...p, health: { ...p.health, goal: 'fuerza', training_styles: ['fuerza'] } }),
      );
      const hRange = mean(compounds(hyp).map((i) => (i.reps_min + i.reps_max) / 2));
      const sRange = mean(compounds(str).map((i) => (i.reps_min + i.reps_max) / 2));
      expect(compounds(hyp).length).toBeGreaterThan(0);
      expect(sRange).toBeLessThan(hRange);
    });
  }

  // P8b se evalúa por día. Un día con menos de 2 roles distintos (p. ej. solo compuestos principales)
  // puede justificar una prescripción uniforme: se SALTA de forma visible.
  type Roled = GeneratedExercise & { role?: string };
  for (const p of SYNTHETIC_PROFILES) {
    for (const d of routineOf(p).days) {
      const s = d.exercises.filter((i) => isStrength(byId(i.exercise_id))) as Roled[];
      const roles = new Set(s.map((i) => i.role).filter(Boolean));
      const title = `P8b día ${d.day_index} prescripción no uniforme | ${p.label}`;
      if (s.length > 0 && roles.size < 2 && s.every((i) => i.role !== undefined)) {
        it.skip(`${title} [INAPLICABLE: menos de 2 roles distintos en el día]`, () => undefined);
        continue;
      }
      it(title, () => {
        expect(
          s.every((i) => i.role !== undefined),
          'role ausente en algún ejercicio',
        ).toBe(true);
        const kinds = new Set(
          s.map(
            (i) =>
              `${i.sets}|${i.reps_min}|${i.reps_max}|${i.rest_seconds}|${JSON.stringify(
                (i as GeneratedExercise & { rir_target?: number[] }).rir_target ?? [i.rir_min, i.rir_max],
              )}`,
          ),
        );
        expect(kinds.size).toBeGreaterThan(1);
      });
    }
  }
});

// ---------------------------------------------------------------- P9 RIR por tipo

describe('P9 RIR por tipo de ejercicio (perfiles de hipertrofia)', () => {
  const rows = SYNTHETIC_PROFILES.filter(
    (p) => p.health.goal === 'ganar_musculo' && p.health.training_styles.includes('hipertrofia'),
  );
  const rir = (i: GeneratedExercise) => ((i.rir_min ?? 0) + (i.rir_max ?? 0)) / 2;
  for (const p of rows) {
    it(`P9a RIR medio de compuestos >= RIR medio de aislamientos | ${p.label}`, () => {
      const r = routineOf(p);
      const comp = compounds(r).map(rir);
      const isoR = strengthItems(r)
        .filter((i) => byId(i.exercise_id).mechanic === 'isolation')
        .map(rir);
      expect(comp.length).toBeGreaterThan(0);
      expect(isoR.length).toBeGreaterThan(0);
      expect(mean(comp)).toBeGreaterThanOrEqual(mean(isoR));
    });
    it(`P9b el RIR no es idéntico en todo el plan | ${p.label}`, () => {
      const kinds = new Set(strengthItems(routineOf(p)).map((i) => `${i.rir_min}-${i.rir_max}`));
      expect(kinds.size).toBeGreaterThan(1);
    });
  }
});

// ---------------------------------------------------------------- P10 tiempo

describe('P10 Tiempo estimado <= duración declarada + 10 %', () => {
  forProfiles('P10', (p, r) => {
    const declared = p.health.session_minutes ?? 60;
    const over = r.days
      .filter((d) => d.estimated_minutes > declared * 1.1)
      .map((d) => `día ${d.day_index}: ${d.estimated_minutes} min`);
    expect(over).toEqual([]);
  });
});

describe('P9c Sin RIR 0 en principiantes, condición médica ni embarazo', () => {
  forProfiles(
    'P9c',
    (_p, r) => {
      const zero = strengthItems(r).filter((i) => i.rir_min === 0 || i.rir_max === 0);
      expect(zero.map((i) => byId(i.exercise_id).name)).toEqual([]);
    },
    (p) => (p.level === 0 || p.tags.includes('cautela') ? null : 'ni principiante ni cautela'),
  );
});

// ---------------------------------------------------------------- P11-P13 plan de series

/** Forma acordada con Opus: `set_plan` en GeneratedExercise (aún no existe en producción). */
interface SetSpec {
  kind: 'aproximacion' | 'efectiva' | 'top' | 'backoff' | 'drop';
  reps: [number, number];
  rir: number | null;
  load_pct?: number;
  rest_sec: number;
  counts_as_volume: boolean;
}
type WithPlan = GeneratedExercise & { set_plan?: SetSpec[] };
const planOf = (i: GeneratedExercise): SetSpec[] => (i as WithPlan).set_plan ?? [];
const externalLoad = (e: Exercise) => e.equipment !== 'body only' && e.equipment !== null;

describe('P11 Calentamiento: primer compuesto principal con carga externa de cada día', () => {
  forProfiles('P11', (_p, r) => {
    const missing: string[] = [];
    for (const d of r.days) {
      const first = d.exercises.find((i) => isMainCompound(byId(i.exercise_id)) && externalLoad(byId(i.exercise_id)));
      if (!first) continue;
      const ok = planOf(first).some((s) => s.kind === 'aproximacion' && s.counts_as_volume === false);
      if (!ok) missing.push(`día ${d.day_index}: ${byId(first.exercise_id).name}`);
    }
    expect(missing).toEqual([]);
  });
});

describe('P12 Coherencia del plan de series', () => {
  forProfiles('P12', (_p, r) => {
    const bad: string[] = [];
    for (const i of strengthItems(r)) {
      const plan = planOf(i);
      if (plan.length === 0) {
        bad.push(`${byId(i.exercise_id).name}: sin set_plan`);
        continue;
      }
      const eff = plan.filter((s) => s.counts_as_volume && ['efectiva', 'top', 'backoff'].includes(s.kind)).length;
      if (eff !== i.sets) bad.push(`${byId(i.exercise_id).name}: ${eff} series efectivas, sets=${i.sets}`);
      plan.forEach((s, k) => {
        if (s.kind !== 'drop') return;
        const prev = plan[k - 1];
        if (
          !prev ||
          !['efectiva', 'backoff'].includes(prev.kind) ||
          s.load_pct === undefined ||
          !(s.load_pct < (prev.load_pct ?? 1))
        )
          bad.push(`${byId(i.exercise_id).name}: drop sin efectiva/backoff previa o load_pct no menor que el previo`);
      });
    }
    expect(bad).toEqual([]);
  });
});

describe('P13 Técnicas avanzadas por perfil', () => {
  forProfiles(
    'P13a sin drop ni top',
    (_p, r) => {
      const adv = strengthItems(r).filter((i) => planOf(i).some((s) => s.kind === 'drop' || s.kind === 'top'));
      expect(adv.map((i) => byId(i.exercise_id).name)).toEqual([]);
      // Sin set_plan en absoluto la propiedad sería vacía: se exige que el campo exista.
      expect(strengthItems(r).every((i) => (i as WithPlan).set_plan !== undefined)).toBe(true);
    },
    (p) => (p.level === 0 || p.tags.includes('cautela') ? null : 'solo principiante, condición médica y embarazo'),
  );

  it('P13b fuerza intermedio: algún compuesto principal con top seguido de backoff', () => {
    const p = SYNTHETIC_PROFILES.find((x) => x.id.startsWith('synthetic-04-'))!;
    const ok = compounds(routineOf(p)).some((i) => {
      const k = planOf(i).map((s) => s.kind);
      const t = k.indexOf('top');
      return t >= 0 && k[t + 1] === 'backoff';
    });
    expect(ok).toBe(true);
  });
});

// ---------------------------------------------------------------- P15 núcleo de seguridad

describe('P15 La rutina generada no tiene ningún bloqueo del núcleo de seguridad', () => {
  forProfiles('P15', (p, r) => {
    const findings = validatePlan(
      r.days.map((d) => ({
        day: d.day_index,
        items: d.exercises.map((i) => ({
          exercise_id: i.exercise_id,
          sets: i.sets,
          reps_min: i.reps_min,
          reps_max: i.reps_max,
          rest_seconds: i.rest_seconds,
        })),
      })),
      {
        injuries: p.injuries,
        pregnancy_status: p.health.pregnancy_status,
        has_medical_condition: p.health.has_medical_condition,
        age: p.age,
        equipment: p.gear,
        level: p.level,
      },
      BY_ID,
    );
    expect(findings.filter((f) => f.level === 'bloqueo').map((f) => `${f.code} ${f.exercise_id}`)).toEqual([]);
  });
});
