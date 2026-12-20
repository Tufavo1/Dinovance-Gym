import type { LoadKind } from '../progression/load-units';
import type { ExerciseSession, RecordedSet } from '../progression/progression';
import { e1rm, pctOf1RM, rpeFromRir } from '../training/strength-math';
import { percentOfOneRm, resolveOneRm, type ManualOneRm, type OneRmSource } from '../training/one-rm';
import { toKg } from '../progression/load-units';

export interface ExerciseEffortMetrics {
  ratedSets: number;
  reserveFourOrMore: number;
  atLimit: number;
  averageRpe: number | null;
  strength: {
    unit: 'kg' | 'lb';
    estimatedMax: number;
    estimateSessions: number;
    /** 1RM de referencia (manual reciente o el estimado) y qué % de él fue la carga más alta de la última sesión. */
    oneRm: { kg: number; source: OneRmSource; percentOfLoad: number | null } | null;
    reference: {
      sessions: number;
      recentLoad: number;
      percent: number;
      estimated8Rm: number;
      estimated10Rm: number;
    } | null;
  } | null;
}

const REFERENCE_DAYS = 28 * 86_400_000;
const round = (value: number) => Math.round(value * 10) / 10;

function isWorkingSet(set: RecordedSet): set is RecordedSet & { reps: number } {
  return (
    set.kind !== 'aproximacion' &&
    set.kind !== 'drop' &&
    set.reps !== null &&
    Number.isInteger(set.reps) &&
    set.reps > 0
  );
}

function sessionEstimate(session: ExerciseSession) {
  let estimatedMax = 0;
  let highestLoad = 0;
  for (const set of session.sets) {
    if (
      !isWorkingSet(set) ||
      set.shortfall ||
      set.load === null ||
      !Number.isFinite(set.load) ||
      set.load <= 0 ||
      set.rir === null ||
      !Number.isInteger(set.rir) ||
      set.rir < 0 ||
      set.rir >= 4 ||
      set.reps + set.rir > 10
    ) {
      continue;
    }
    estimatedMax = Math.max(estimatedMax, e1rm(set.load, set.reps, set.rir));
    highestLoad = Math.max(highestLoad, set.load);
  }
  return estimatedMax > 0 ? { estimatedMax, highestLoad } : null;
}

/** La etiqueta «4 o más» es un intervalo. Se cuenta aparte de los RPE con un RIR exacto. */
export function exerciseEffortMetrics(
  current: readonly ExerciseSession[],
  previous: readonly ExerciseSession[],
  loadKind: LoadKind,
  excludedStrengthWorkoutIds: ReadonlySet<string> = new Set(),
  manualOneRm: { exerciseId: string; map: ReadonlyMap<string, ManualOneRm> } | null = null,
): ExerciseEffortMetrics {
  const reserves = current
    .flatMap((session) => session.sets)
    .filter(isWorkingSet)
    .map((set) => set.rir)
    .filter((rir): rir is number => rir !== null && Number.isInteger(rir) && rir >= 0);
  const exact = reserves.filter((rir) => rir < 4);
  const result: ExerciseEffortMetrics = {
    ratedSets: reserves.length,
    reserveFourOrMore: reserves.length - exact.length,
    atLimit: exact.filter((rir) => rir === 0).length,
    averageRpe: exact.length ? round(exact.reduce((sum, rir) => sum + rpeFromRir(rir), 0) / exact.length) : null,
    strength: null,
  };

  if (loadKind !== 'total') return result;
  const latest = current.at(-1);
  const unit = latest?.unit;
  if (unit !== 'kg' && unit !== 'lb') return result;

  const comparable = (session: ExerciseSession) =>
    session.unit === unit && !excludedStrengthWorkoutIds.has(session.workoutId);
  const currentEstimates = current
    .filter(comparable)
    .map(sessionEstimate)
    .filter((estimate) => estimate !== null);
  if (!currentEstimates.length) return result;

  const firstDate = new Date(current[0].date).getTime();
  const previousEstimates = previous
    .filter((session) => {
      const age = firstDate - new Date(session.date).getTime();
      return comparable(session) && age > 0 && age <= REFERENCE_DAYS;
    })
    .map(sessionEstimate)
    .filter((estimate) => estimate !== null)
    .map((estimate) => estimate.estimatedMax)
    .sort((a, b) => a - b);
  result.strength = {
    unit,
    estimatedMax: round(Math.max(...currentEstimates.map((estimate) => estimate.estimatedMax))),
    estimateSessions: currentEstimates.length,
    oneRm: null,
    reference: null,
  };
  {
    const estimatedKg = toKg(result.strength.estimatedMax, unit);
    const lastRecent = latest && comparable(latest) ? sessionEstimate(latest) : null;
    const resolved = manualOneRm
      ? resolveOneRm(manualOneRm.exerciseId, manualOneRm.map, estimatedKg, latest?.date ?? new Date())
      : null;
    if (resolved) {
      const loadKg = lastRecent ? toKg(lastRecent.highestLoad, unit) : null;
      result.strength.oneRm = {
        kg: resolved.kg,
        source: resolved.source,
        percentOfLoad: loadKg === null ? null : percentOfOneRm(loadKg, resolved.kg),
      };
    }
  }
  const recent = latest && comparable(latest) ? sessionEstimate(latest) : null;
  if (previousEstimates.length < 2 || !recent) return result;

  const middle = Math.floor(previousEstimates.length / 2);
  const median = (previousEstimates[middle] + previousEstimates[Math.floor((previousEstimates.length - 1) / 2)]) / 2;
  result.strength.reference = {
    sessions: previousEstimates.length,
    recentLoad: recent.highestLoad,
    percent: Math.round((recent.highestLoad / median) * 100),
    estimated8Rm: round((median * pctOf1RM(8)) / 100),
    estimated10Rm: round((median * pctOf1RM(10)) / 100),
  };
  return result;
}
