/**
 * Orquestador de la próxima sesión (fase 7b). TypeScript puro y determinista, sin Angular.
 * Aplica las decisiones del motor adaptativo y el plan semanal sobre la prescripción BASE de un ejercicio.
 * No muta sus argumentos.
 *
 * - `state` es la prescripción base; `next` es lo que se hace en la semana dada.
 * - `rir_offset` no es acumulativo: se aplica una vez sobre el estado recibido.
 * - `volume_delta_sets` de la semana lo aplica `applyWeeklyVolume`, no `applyDecisions`.
 */
import type { Decision } from '../adaptation/analyze';
import type { WeekPlan } from '../planning/mesocycle';
import { BIG_GROUP_LABEL, BIG_GROUPS } from '../prescription/volume';
import { ENGINE_VERSION, type ExerciseRole } from '../prescription/set-plan';
import { plural } from '../format-number';

export interface ExerciseState {
  exercise_id: string;
  load: number | null;
  /** Series de esta semana (en descarga, menos que base_sets). */
  sets: number;
  /** Series de la prescripción base. */
  base_sets: number;
  reps: [number, number];
  rir: [number, number];
  rest_sec: number;
  increment: number;
}

export interface ApplyCtx {
  cautious: boolean;
  /** Nivel declarado: 0 principiante, 1 intermedio, 2 avanzado. */
  level: 0 | 1 | 2;
  days_since_last_session?: number;
  /** Unidad que se escribe tras un peso ("kg", "lb"); "" si no es de masa. Por defecto "kg". */
  unit_label?: string;
}

export interface ApplyResult {
  next: ExerciseState;
  /** Decisiones que efectivamente se aplicaron (más la explicación E1 si hubo pausa). */
  applied: Decision[];
  swap_suggested: boolean;
  progression_blocked: boolean;
  recovery_recommended: boolean;
}

// ---------------------------------------------------------------- Constantes

/** E1: días sin entrenar el ejercicio a partir de los cuales no se sube la carga al volver. */
const RETURN_AFTER_DAYS = 14;
/** Series mínimas que deja reducir_volumen (A4/A5). */
const MIN_SETS = 2;
/** Series mínimas en descarga. */
const MIN_DELOAD_SETS = 1;
/** Piso de rir_min con RIR a la baja (R-04): cautela 2, principiante 1, resto 0. */
const RIR_FLOOR_CAUTIOUS = 2;
const RIR_FLOOR_BEGINNER = 1;
const RIR_FLOOR_DEFAULT = 0;

export const ENGINE_RULES: Record<string, { description: string; evidence: string[] }> = {
  E1: {
    description: 'Regreso tras 14 días o más sin entrenar el ejercicio: no se sube la carga.',
    evidence: ['R-06'],
  },
  E2: {
    description: 'Semana más suave: menos series, más repeticiones en reserva y la carga no sube.',
    evidence: ['R-10', 'R-04'],
  },
  E3: {
    description:
      'Cantidad de series: +1 al primer ejercicio compuesto de cada grupo grande y -1 al último (mínimo 2). Los aislamientos no suben.',
    evidence: ['R-01'],
  },
  E4: {
    description: 'Fatiga o molestias de la semana anterior frenan la progresión hasta que haya datos de recuperación.',
    evidence: ['R-04', 'R-10'],
  },
};

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function returnDecision(state: ExerciseState, days: number, unitLabel = 'kg'): Decision {
  const load =
    state.load === null ? 'la carga anterior' : unitLabel ? `${state.load} ${unitLabel}` : String(state.load);
  return {
    kind: 'mantener',
    rule: 'E1',
    scope: 'proxima',
    engine_version: ENGINE_VERSION,
    data_used: {
      days_since_last_session: days,
      threshold_days: RETURN_AFTER_DAYS,
      evidence: ENGINE_RULES['E1']!.evidence,
    },
    previous: { load: state.load },
    change: { load: state.load },
    justification: `Pausa de ${days} ${plural(days, 'día', 'días')}: no subas la carga y retoma con ${load}.`,
  };
}

/** Un RIR tras el offset de la semana; con offset negativo respeta el piso (cautela 2, principiante 1, resto 0). */
export function shiftRir(rir: number, offset: number, ctx: Pick<ApplyCtx, 'cautious' | 'level'>): number {
  if (offset >= 0) return rir + offset;
  const floor = ctx.cautious ? RIR_FLOOR_CAUTIOUS : ctx.level === 0 ? RIR_FLOOR_BEGINNER : RIR_FLOOR_DEFAULT;
  return Math.max(Math.min(rir, floor), rir + offset);
}

/** RIR tras el offset de la semana; con offset negativo respeta el piso de rir_min. */
function offsetRir(rir: [number, number], offset: number, ctx: ApplyCtx): [number, number] {
  if (offset === 0) return [rir[0], rir[1]];
  const lo = shiftRir(rir[0], offset, ctx);
  const hi = offset > 0 ? rir[1] + offset : Math.max(lo, rir[1] + offset);
  return [lo, hi];
}

/** Aplica las decisiones de la sesión anterior y la fase de la semana. Pura. */
export function applyDecisions(
  state: ExerciseState,
  decisions: readonly Decision[],
  week: WeekPlan,
  ctx: ApplyCtx,
): ApplyResult {
  const deload = week.phase === 'descarga';
  const returning = ctx.days_since_last_session !== undefined && ctx.days_since_last_session >= RETURN_AFTER_DAYS;
  const blocked = decisions.some((d) => d.kind === 'bloquear_progresion');
  const lowers = decisions.some((d) => d.kind === 'bajar_carga');
  const raiseAllowed = !blocked && !deload && !returning && !lowers;

  let load = state.load;
  let baseSets = state.base_sets;
  let rest = state.rest_sec;
  let reps: [number, number] = [state.reps[0], state.reps[1]];
  const applied: Decision[] = [];
  let swap = false;
  let recovery = false;

  for (const d of decisions) {
    switch (d.kind) {
      case 'subir_carga': {
        if (!raiseAllowed) continue;
        const v = num(d.change['load']);
        if (v !== null) load = v;
        break;
      }
      case 'ajustar_reps': {
        if (!raiseAllowed) continue;
        const v = d.change['reps'];
        if (Array.isArray(v) && v.length === 2 && v.every((x) => num(x) !== null))
          reps = [v[0] as number, v[1] as number];
        break;
      }
      case 'bajar_carga': {
        const v = num(d.change['load']);
        if (v !== null) load = v;
        break;
      }
      case 'reducir_volumen':
        baseSets = Math.max(MIN_SETS, Math.min(baseSets, baseSets - 1));
        break;
      case 'ajustar_descanso': {
        const v = num(d.change['rest_sec']);
        if (v !== null) rest = v;
        break;
      }
      case 'cambiar_ejercicio':
        swap = true;
        break;
      case 'recuperacion':
        recovery = true;
        break;
      default:
        break;
    }
    applied.push(d);
  }
  if (returning) applied.push(returnDecision(state, ctx.days_since_last_session as number, ctx.unit_label));

  const sets = deload ? Math.max(MIN_DELOAD_SETS, Math.round(baseSets * week.volume_factor)) : baseSets;
  return {
    next: {
      ...state,
      load,
      sets,
      base_sets: baseSets,
      rest_sec: rest,
      reps,
      rir: offsetRir(state.rir, week.rir_offset, ctx),
    },
    applied,
    swap_suggested: swap,
    progression_blocked: blocked,
    recovery_recommended: recovery,
  };
}

// ---------------------------------------------------------------- Volumen semanal

const BIG_GROUP_NAMES = new Set<string>([
  ...Object.keys(BIG_GROUPS),
  ...Object.values(BIG_GROUPS).flat(),
  ...Object.values(BIG_GROUP_LABEL),
]);

const isCompound = (role: ExerciseRole): boolean => role === 'compuesto_principal' || role === 'compuesto_secundario';

/**
 * Aplica volume_delta_sets de la semana por grupo grande: suma al PRIMER compuesto del grupo (sin pasar
 * de maxSetsPerExercise) o resta al ÚLTIMO compuesto (mínimo 2). Grupo null, grupos pequeños y
 * aislamientos no cambian. Conserva orden y longitud; pura.
 */
export function applyWeeklyVolume<T extends ExerciseState & { group: string | null; role: ExerciseRole }>(
  items: readonly T[],
  week: WeekPlan,
  maxSetsPerExercise: number,
): T[] {
  const out = items.map((i) => ({ ...i, reps: [...i.reps] as [number, number], rir: [...i.rir] as [number, number] }));
  const delta = week.volume_delta_sets;
  if (delta === 0) return out;

  const groups = new Set(out.flatMap((i) => (i.group !== null && BIG_GROUP_NAMES.has(i.group) ? [i.group] : [])));
  for (const g of [...groups].sort()) {
    const idxs = out.flatMap((i, k) => (i.group === g && isCompound(i.role) ? [k] : []));
    if (!idxs.length) continue;
    const k = delta > 0 ? idxs[0]! : idxs[idxs.length - 1]!;
    const it = out[k]!;
    const base =
      delta > 0
        ? Math.max(it.base_sets, Math.min(maxSetsPerExercise, it.base_sets + delta))
        : Math.max(Math.min(it.base_sets, MIN_SETS), it.base_sets + delta);
    it.sets = it.sets + (base - it.base_sets);
    it.base_sets = base;
  }
  return out;
}
