/**
 * Adapta un día de entrenamiento al tiempo disponible. TypeScript puro y determinista.
 *
 * La movilidad (protocolo de `mobility.ts`, unos 11 min) se descuenta primero y NUNCA se recorta. Después, en este
 * orden: 1) baja series de los aislamientos del final (mínimo 2); 2) quita aislamientos del final; 3) baja series de
 * los compuestos que no son el primero (mínimo 2). Nunca quita el primer compuesto principal del día ni deja sin
 * trabajo a un músculo que el día entrenaba. Si ni así cabe, devuelve lo mínimo y lo explica.
 */
import type { Exercise } from '../models';
import { estimateMinutesFor } from '../routine/estimate';
import { roleOf } from '../routine/prescription';
import { GENERAL_MOBILITY_MINUTES } from './mobility';

export interface FitItem {
  exercise_id: string;
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  notes: string | null;
  set_plan?: { kind: string }[];
}

export interface FitDay<T extends FitItem = FitItem> {
  exercises: T[];
}

export interface FitOptions {
  catalog: ReadonlyMap<string, Exercise>;
  /** Minutos de movilidad que se descuentan (por defecto, el protocolo general). */
  mobilityMinutes?: number;
  /** Mínimo de series que se deja a un ejercicio al recortar. */
  minSets?: number;
}

export interface FitResult<T extends FitItem = FitItem> {
  items: T[];
  removed: string[];
  reducedSets: { exercise_id: string; from: number; to: number }[];
  /** Minutos estimados del día resultante, sin la movilidad. */
  estimatedMinutes: number;
  /** Cabe en el tiempo disponible (con la movilidad descontada). */
  fits: boolean;
  explanation: string[];
}

const DEFAULT_MIN_SETS = 2;
const isIsolationTail = (ex: Exercise | undefined): boolean => {
  if (!ex) return false;
  const r = roleOf(ex);
  return r === 'aislamiento' || r === 'core';
};
const isStrength = (ex: Exercise | undefined): boolean =>
  !!ex && ex.category !== 'stretching' && ex.category !== 'cardio';

function withSets<T extends FitItem>(item: T, sets: number): T {
  const out: T = { ...item, sets };
  if (item.set_plan) {
    let toRemove = item.sets - sets;
    const plan = [...item.set_plan];
    for (let i = plan.length - 1; i >= 0 && toRemove > 0; i--) {
      if (plan[i].kind === 'efectiva') {
        plan.splice(i, 1);
        toRemove--;
      }
    }
    out.set_plan = plan;
  }
  return out;
}

export function fitToTime<T extends FitItem>(day: FitDay<T>, availableMinutes: number, opts: FitOptions): FitResult<T> {
  const { catalog } = opts;
  const mobility = opts.mobilityMinutes ?? GENERAL_MOBILITY_MINUTES;
  const minSets = opts.minSets ?? DEFAULT_MIN_SETS;
  const budget = availableMinutes - mobility;
  const name = (id: string): string => {
    const e = catalog.get(id);
    return e?.name_es ?? e?.name ?? id;
  };
  const minutes = (list: T[]): number => estimateMinutesFor(list, catalog as Map<string, Exercise>);

  let items = day.exercises.map((e) => ({ ...e }));
  const removed: string[] = [];
  const original = new Map(items.map((e) => [e.exercise_id, e.sets]));
  const explanation: string[] = [`Se descuentan ${Math.round(mobility)} min de movilidad: esa parte no se recorta.`];

  // Protegido: el primer compuesto principal; si no hay, el primer compuesto de fuerza.
  const firstOf = (pred: (e: Exercise) => boolean): string | null =>
    items.find((it) => {
      const ex = catalog.get(it.exercise_id);
      return !!ex && isStrength(ex) && pred(ex);
    })?.exercise_id ?? null;
  const protectedId = firstOf((e) => roleOf(e) === 'compuesto_principal') ?? firstOf((e) => e.mechanic === 'compound');

  const targets = new Set<string>();
  for (const it of items) {
    const ex = catalog.get(it.exercise_id);
    if (isStrength(ex)) for (const m of ex!.primary_muscles.slice(0, 1)) targets.add(m);
  }
  const covered = (list: T[], muscle: string): boolean =>
    list.some((it) => {
      const ex = catalog.get(it.exercise_id);
      return isStrength(ex) && ex!.primary_muscles.includes(muscle);
    });

  const fits = () => minutes(items) <= budget;
  const indexOfLast = (pred: (it: T, ex: Exercise | undefined) => boolean): number[] =>
    items
      .map((it, i) => i)
      .filter((i) => pred(items[i], catalog.get(items[i].exercise_id)))
      .reverse();

  const reduceSets = (pred: (it: T, ex: Exercise | undefined) => boolean) => {
    let changed = true;
    while (!fits() && changed) {
      changed = false;
      for (const i of indexOfLast(pred)) {
        if (fits()) break;
        if (items[i].sets > minSets) {
          items[i] = withSets(items[i], items[i].sets - 1);
          changed = true;
        }
      }
    }
  };

  if (!fits()) {
    // 1) Series de los aislamientos del final.
    const tailIso = (it: T, ex: Exercise | undefined) =>
      it.exercise_id !== protectedId && isIsolationTail(ex) && isStrength(ex);
    reduceSets(tailIso);

    // 2) Quitar aislamientos del final sin dejar un músculo sin trabajo.
    for (const i of indexOfLast(tailIso)) {
      if (fits()) break;
      const ex = catalog.get(items[i].exercise_id)!;
      const rest = items.filter((_, k) => k !== i);
      const muscle = ex.primary_muscles[0];
      if (targets.has(muscle) && !covered(rest, muscle)) continue;
      removed.push(items[i].exercise_id);
      items = rest;
    }

    // 3) Series de los compuestos que no son el primero.
    reduceSets((it, ex) => it.exercise_id !== protectedId && isStrength(ex) && !isIsolationTail(ex));
  }

  const reducedSets = items
    .filter((it) => it.sets < (original.get(it.exercise_id) ?? it.sets))
    .map((it) => ({ exercise_id: it.exercise_id, from: original.get(it.exercise_id)!, to: it.sets }));
  for (const r of reducedSets) explanation.push(`${name(r.exercise_id)}: de ${r.from} a ${r.to} series.`);
  for (const id of removed) explanation.push(`Se quitó ${name(id)} para que el día quepa.`);
  const estimatedMinutes = minutes(items);
  const ok = estimatedMinutes <= budget;
  if (!ok) {
    explanation.push(
      `Aun así el día dura unos ${estimatedMinutes} min y te quedan ${Math.max(0, Math.round(budget))}: es lo mínimo que se puede dejar sin quitar el ejercicio principal ni dejar un músculo sin trabajo.`,
    );
  } else if (reducedSets.length === 0 && removed.length === 0) {
    explanation.push('El día ya cabe en tu tiempo: no se cambió nada.');
  }
  return { items, removed, reducedSets, estimatedMinutes, fits: ok, explanation };
}
