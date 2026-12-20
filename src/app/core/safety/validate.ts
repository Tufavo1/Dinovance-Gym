/**
 * Núcleo de seguridad compartido (ADR-002). TypeScript puro y determinista: el generador, el creador
 * manual y las pruebas lo usan; la base de datos aplica las mismas reglas de contraindicación en
 * `public.exercise_block_reasons` (datos generados desde `contraindications.ts`).
 *
 * Tres niveles:
 *  - bloqueo: no se puede guardar (salud y datos imposibles). Nunca se relaja.
 *  - advertencia: conviene corregirlo, pero la persona decide.
 *  - recomendación: sugerencia de mejora.
 */
import { availableGear, gearFor } from '../equipment';
import { bigGroupRange } from '../evidence/programming';
import type { Exercise, ExerciseContraindication } from '../models';
import { strengthMinutes } from '../routine/prescription';
import { NOT_FOR_ROUTINE } from '../routine/rules';
import { BIG_GROUPS, BIG_GROUP_LABEL, fractionalSets } from '../prescription/volume';
import {
  highRiskCategory,
  injuryBlocks,
  isCautious,
  postpartumBlocks,
  pregnancyBlocks,
  type InjuryLite,
} from './contraindications';
import { plural } from '../format-number';

export type SafetyLevel = 'bloqueo' | 'advertencia' | 'recomendacion';

export interface SafetyFinding {
  level: SafetyLevel;
  code: string;
  message: string;
  day?: number;
  exercise_id?: string;
  /** Ejercicios seguros con el mismo músculo principal o patrón (solo en bloqueos por contraindicación). */
  alternatives?: string[];
}

export interface SafetyContext {
  injuries: InjuryLite[];
  pregnancy_status?: string | null;
  has_medical_condition?: boolean | null;
  age?: number | null;
  equipment: string[];
  /** 0 principiante, 1 intermedio, 2 avanzado. */
  level: 0 | 1 | 2;
  session_minutes?: number | null;
  /**
   * Contraindicaciones por ejercicio y zona del catálogo (`public.exercise_contraindications`). Se usan
   * como las reglas generales: con una lesión ACTIVA en esa zona el ejercicio se bloquea.
   */
  exercise_contraindications?: ExerciseContraindication[];
  /**
   * Ejercicios que un profesional autorizó a ESTA persona (`public.exercise_clearances`). Solo lo envía el creador
   * manual: un bloqueo de salud o embarazo de un ejercicio autorizado pasa a la advertencia `AUTORIZADO_PROFESIONAL`
   * (la base hace lo mismo en `_exercise_restrictions_for`). El generador nunca lo recibe.
   */
  clearances?: ReadonlySet<string>;
}

export interface PlanItemLite {
  exercise_id: string;
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
}

export interface PlanDayLite {
  day: number;
  items: PlanItemLite[];
}

export interface BlockReason {
  code: string;
  message: string;
}

/** Límites de las tablas (`routine_exercises`): sets 1-20, reps 1-100, descanso 0-600 s. */
export const LIMITS = { sets: [1, 20], reps: [1, 100], rest: [0, 600] } as const;
const MAX_ALTERNATIVES = 5;
/** Código de la advertencia que sustituye a un bloqueo de salud cuando un profesional autorizó el ejercicio. */
export const AUTHORIZED_CODE = 'AUTORIZADO_PROFESIONAL';
/** Sin `session_minutes` se avisa a partir de este tiempo por sesión. */
const DEFAULT_MAX_MINUTES = 120;
const CARDIO_MINUTES = 20;
const WARMUP_MINUTES = 5;
const FAST_RECOVERY = new Set(['abdominals', 'calves', 'forearms']);

const isWork = (e: Exercise) => e.category !== 'stretching' && e.category !== 'cardio';
const inRange = (n: number, [lo, hi]: readonly [number, number]) => Number.isInteger(n) && n >= lo && n <= hi;

/** Motivos por los que este ejercicio NO debe usar esta persona (vacío = seguro). */
export function exerciseBlockReasons(ex: Exercise, ctx: SafetyContext): BlockReason[] {
  const out: BlockReason[] = [];
  const active = ctx.injuries.filter((i) => i.status === 'activa');
  const manual = ctx.exercise_contraindications ?? [];
  const areas = [
    ...new Set(
      active
        .filter(
          (i) => injuryBlocks(ex, [i]) || manual.some((c) => c.exercise_id === ex.id && c.body_area === i.body_area),
        )
        .map((i) => i.body_area),
    ),
  ].sort();
  if (areas.length) {
    out.push({ code: 'CONTRA_LESION', message: `Lesión activa (${areas.join(', ')}): este ejercicio carga esa zona.` });
  }
  const pregnant = ctx.pregnancy_status === 'embarazada';
  const postpartum = ctx.pregnancy_status === 'posparto';
  if (pregnant && (pregnancyBlocks(ex) || highRiskCategory(ex))) {
    out.push({
      code: 'CONTRA_EMBARAZO',
      message: 'Durante el embarazo se evita este ejercicio (impacto, posición o presión abdominal).',
    });
  }
  const senior = ctx.age !== null && ctx.age !== undefined && ctx.age >= 60;
  const condition =
    ((!!ctx.has_medical_condition || senior) && highRiskCategory(ex)) ||
    (postpartum && (postpartumBlocks(ex) || highRiskCategory(ex)));
  if (condition) {
    out.push({
      code: 'CONTRA_CONDICION',
      message: 'Por tu condición de salud, edad o posparto se evita este ejercicio (alto riesgo).',
    });
  }
  return out;
}

/** Alternativas seguras: mismo músculo principal o patrón, no bloqueadas; orden determinista. */
function alternativesFor(ex: Exercise, ctx: SafetyContext, catalog: Map<string, Exercise>): string[] {
  const gear = availableGear(ctx.equipment);
  const ranked: { id: string; tier: number; gear: number }[] = [];
  for (const alt of catalog.values()) {
    if (alt.id === ex.id || NOT_FOR_ROUTINE.test(alt.name) || isWork(alt) !== isWork(ex)) continue;
    const sameMuscle = alt.primary_muscles.some((m) => ex.primary_muscles.includes(m));
    const samePattern = !!alt.movement_pattern && alt.movement_pattern === ex.movement_pattern;
    if (!sameMuscle && !samePattern) continue;
    if (exerciseBlockReasons(alt, ctx).length) continue;
    const need = gearFor(alt, gear, ctx.level);
    ranked.push({
      id: alt.id,
      tier: sameMuscle && samePattern ? 0 : sameMuscle ? 1 : 2,
      gear: need && need.every((g) => gear.has(g)) ? 0 : 1,
    });
  }
  ranked.sort((a, b) => a.gear - b.gear || a.tier - b.tier || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return ranked.slice(0, MAX_ALTERNATIVES).map((r) => r.id);
}

function itemMinutes(ex: Exercise, it: PlanItemLite): number {
  if (ex.category === 'stretching') return 1;
  if (ex.category === 'cardio') return CARDIO_MINUTES;
  return strengthMinutes(it);
}

/** Valida un plan semanal. No modifica la entrada. */
export function validatePlan(days: PlanDayLite[], ctx: SafetyContext, catalog: Map<string, Exercise>): SafetyFinding[] {
  const out: SafetyFinding[] = [];
  const gear = availableGear(ctx.equipment);
  const all: PlanItemLite[] = [];
  const maxMinutes = ctx.session_minutes ? ctx.session_minutes * 1.1 : DEFAULT_MAX_MINUTES;

  for (const d of days) {
    let minutes = 0;
    for (const it of d.items) {
      all.push(it);
      const ex = catalog.get(it.exercise_id);
      if (!ex) {
        out.push({
          level: 'bloqueo',
          code: 'EJERCICIO_DESCONOCIDO',
          message: 'Un ejercicio del plan no existe en el catálogo.',
          day: d.day,
          exercise_id: it.exercise_id,
        });
      }
      if (
        !inRange(it.sets, LIMITS.sets) ||
        !inRange(it.reps_min, LIMITS.reps) ||
        !inRange(it.reps_max, LIMITS.reps) ||
        it.reps_min > it.reps_max ||
        !inRange(it.rest_seconds, LIMITS.rest)
      ) {
        out.push({
          level: 'bloqueo',
          code: 'RANGO_INVALIDO',
          message: 'Series (1-20), repeticiones (1-100, mínimo <= máximo) o descanso (0-600 s) fuera de rango.',
          day: d.day,
          exercise_id: it.exercise_id,
        });
      }
      if (!ex) continue;
      const reasons = exerciseBlockReasons(ex, ctx);
      if (reasons.length && ctx.clearances?.has(ex.id)) {
        out.push({
          level: 'advertencia',
          code: AUTHORIZED_CODE,
          message: `Autorizado por tu profesional. Motivo original: ${reasons.map((r) => r.message).join(' ')}`,
          day: d.day,
          exercise_id: it.exercise_id,
        });
      } else if (reasons.length) {
        const alternatives = alternativesFor(ex, ctx, catalog);
        for (const r of reasons) {
          out.push({
            level: 'bloqueo',
            code: r.code,
            message: r.message,
            day: d.day,
            exercise_id: it.exercise_id,
            alternatives,
          });
        }
      }
      const need = gearFor(ex, gear, ctx.level);
      if (!need || !need.every((g) => gear.has(g))) {
        out.push({
          level: 'advertencia',
          code: 'EQUIPO_NO_DISPONIBLE',
          message: 'Falta equipo para este ejercicio en el lugar elegido.',
          day: d.day,
          exercise_id: it.exercise_id,
        });
      }
      if (Number.isFinite(it.sets) && Number.isFinite(it.reps_max) && Number.isFinite(it.rest_seconds)) {
        minutes += itemMinutes(ex, it);
      }
    }
    if (d.items.length > 0 && minutes + WARMUP_MINUTES > maxMinutes) {
      out.push({
        level: 'advertencia',
        code: 'TIEMPO',
        message: `El día dura unos ${Math.round(minutes + WARMUP_MINUTES)} min: más de lo que cabe en la sesión.`,
        day: d.day,
      });
    }
    // Orden: un aislamiento antes de un compuesto de fuerza.
    const work = d.items.map((i) => catalog.get(i.exercise_id)).filter((e): e is Exercise => !!e && isWork(e));
    const firstIso = work.findIndex((e) => e.mechanic === 'isolation');
    if (firstIso >= 0 && work.slice(firstIso + 1).some((e) => e.mechanic === 'compound')) {
      out.push({
        level: 'recomendacion',
        code: 'ORDEN',
        message: 'Conviene hacer primero los ejercicios compuestos, cuando hay más energía.',
        day: d.day,
      });
    }
  }

  // Recuperación: mismo músculo con >= 2 series principales en días consecutivos.
  const primaryByDay = new Map<number, Map<string, number>>();
  for (const d of days) {
    const m = primaryByDay.get(d.day) ?? new Map<string, number>();
    for (const it of d.items) {
      const ex = catalog.get(it.exercise_id);
      if (!ex || !isWork(ex) || !Number.isFinite(it.sets)) continue;
      for (const mu of ex.primary_muscles) m.set(mu, (m.get(mu) ?? 0) + it.sets);
    }
    primaryByDay.set(d.day, m);
  }
  for (const d of [...days].sort((a, b) => a.day - b.day)) {
    const prev = primaryByDay.get(d.day - 1);
    if (!prev) continue;
    for (const [mu, sets] of [...(primaryByDay.get(d.day) ?? [])].sort()) {
      if (sets >= 2 && (prev.get(mu) ?? 0) >= 2 && !FAST_RECOVERY.has(mu)) {
        out.push({
          level: 'advertencia',
          code: 'RECUPERACION_48H',
          message: `Entrenas ${mu} dos días seguidos: un músculo trabajado fuerte necesita unas 48 h.`,
          day: d.day,
        });
      }
    }
  }

  // Volumen semanal (series fraccionales) por grupo grande, con el rango de la fuente única.
  const [lo, hi] = bigGroupRange({
    rank: ctx.level,
    beginner: ctx.level === 0,
    cautious: isCautious(ctx),
    poorSleep: false,
  });
  const valid = all.filter((i) => Number.isFinite(i.sets));
  const missing: string[] = [];
  for (const key of Object.keys(BIG_GROUPS)) {
    const sets = fractionalSets(valid, catalog, BIG_GROUPS[key]);
    const name = BIG_GROUP_LABEL[key] ?? key;
    if (sets > hi) {
      out.push({
        level: 'advertencia',
        code: 'VOLUMEN_ALTO',
        message: `${sets} ${plural(sets, 'serie semanal', 'series semanales')} de ${name}: sobre ${hi} cuesta recuperarse.`,
      });
    } else if (sets > 0 && sets < lo) {
      out.push({
        level: 'advertencia',
        code: 'VOLUMEN_BAJO',
        message: `${sets} ${plural(sets, 'serie semanal', 'series semanales')} de ${name}: bajo ${lo} el estímulo es escaso.`,
      });
    } else if (sets === 0) {
      missing.push(name);
    }
  }
  const anyWork = valid.some((i) => {
    const e = catalog.get(i.exercise_id);
    return !!e && isWork(e);
  });
  if (anyWork && missing.length > 0) {
    out.push({
      level: 'recomendacion',
      code: 'COBERTURA',
      message: `Para un plan equilibrado te faltan: ${missing.join(', ')}.`,
    });
  }
  return out;
}
