/**
 * Búsqueda de ejercicios por nombre (español e inglés) o por implemento ("barra", "polea", "anillas"...). Función
 * pura: la usa el creador de rutinas y se puede probar sin pantalla.
 *
 * Un implemento se reconoce por su etiqueta y por sinónimos de uso cotidiano. Los ejercicios que lo exigen salen en
 * un grupo "Por implemento: …"; el resto de las coincidencias por nombre, en "Por nombre".
 */
import { ALL_GEAR, requiredGear, type GearOption } from '../core/equipment';
import type { Exercise } from '../core/models';

/** Texto sin tildes ni mayúsculas, para comparar. */
export function searchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** Otras formas de decir cada implemento. */
const GEAR_SYNONYMS: Record<string, string[]> = {
  barra: ['barra', 'barra olimpica', 'barra libre', 'discos', 'placas', 'barbell'],
  mancuernas: ['mancuerna', 'mancuernas', 'pesas', 'dumbbell'],
  barra_ez: ['barra ez', 'barra z', 'curl bar', 'ez bar'],
  kettlebells: ['kettlebell', 'pesa rusa', 'pesas rusas'],
  banco: ['banco', 'banca', 'bench'],
  rack: ['rack', 'jaula', 'power rack', 'squat rack'],
  plataforma: ['plataforma', 'halterofilia', 'bumper'],
  barra_romana: ['barra romana', 'multiagarre', 'multi agarre', 'football bar', 'barra de futbol'],
  arms_blaster: ['arms blaster', 'blaster'],
  smith: ['smith', 'maquina smith', 'multipower'],
  poleas: ['polea', 'poleas', 'cable', 'cables', 'crossover'],
  maquinas: ['maquina', 'maquinas', 'machine'],
  cardio: ['cardio', 'trotadora', 'cinta', 'bicicleta', 'eliptica', 'remo'],
  hip_thrust: ['hip thrust', 'maquina de hip thrust'],
  dominadas_asistidas: ['dominadas asistidas', 'maquina asistida'],
  multifuncional: ['multifuncional', 'estacion', 'multi estacion'],
  barra_dominadas: ['barra de dominadas', 'dominadas', 'barra fija'],
  paralelas: ['paralelas', 'fondos', 'dips'],
  bandas: ['banda', 'bandas', 'elastico', 'elasticos', 'liga', 'ligas', 'resistance band'],
  pelota: ['pelota', 'fitball', 'pilates', 'swiss ball'],
  balon_medicinal: ['balon', 'balon medicinal', 'medicine ball', 'wall ball'],
  foam_roller: ['rodillo', 'foam roller', 'espuma'],
  abs_mat: ['colchoneta', 'abs mat', 'mat abdominal'],
  accesorios_polea: ['cuerda', 'agarre v', 'barra recta', 'accesorios de polea'],
  cadenas: ['cadena', 'cadenas'],
  cajon: ['cajon', 'box', 'plataforma de salto'],
  bosu: ['bosu', 'tabla de equilibrio'],
  barra_trampa: ['barra hexagonal', 'trap bar', 'hexagonal'],
  barra_seguridad: ['barra de seguridad', 'safety bar', 'ssb'],
  trineo: ['trineo', 'sled', 'rickshaw'],
  rueda_abdominal: ['rueda abdominal', 'rueda', 'ab wheel'],
  anillas: ['anillas', 'trx', 'suspension', 'rings'],
  strongman: ['strongman', 'yugo', 'neumatico', 'piedra', 'tronco', 'farmer'],
  cuerda_trepar: ['cuerda para trepar', 'trepar'],
};

export interface GearMatch {
  code: string;
  label: string;
}

/** "Barra olímpica y discos (…)" -> "Barra olímpica y discos". */
const cleanLabel = (g: GearOption): string => g.label.replace(/\s*\(.*\)\s*$/, '');

/** Implementos (del catálogo base y los propios) que la búsqueda nombra. Más específicos primero. */
export function matchGear(query: string, ownGear: readonly GearOption[] = []): GearMatch[] {
  const q = searchText(query);
  if (q.length < 3) return [];
  const scored: { m: GearMatch; score: number }[] = [];
  for (const g of [...ALL_GEAR, ...ownGear]) {
    const label = searchText(cleanLabel(g));
    const terms = [label, ...(GEAR_SYNONYMS[g.value] ?? []).map(searchText)];
    let score = 0;
    for (const t of terms) {
      if (t === q) score = Math.max(score, 3);
      else if (t.startsWith(q) || t.split(/\s+/).some((w) => w.startsWith(q))) score = Math.max(score, 2);
      else if (q.length >= 4 && t.includes(q)) score = Math.max(score, 1);
    }
    if (score > 0) scored.push({ m: { code: g.value, label: cleanLabel(g) }, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((s) => s.m);
}

export interface SearchGroups<T> {
  /** Un grupo por implemento nombrado, con los ejercicios que lo exigen. */
  byGear: { gear: GearMatch; items: T[] }[];
  /** Coincidencias por nombre que no están ya en un grupo de implemento. */
  byName: T[];
}

/**
 * Agrupa los resultados de una búsqueda. `nameOf` devuelve el nombre mostrado (español); el original en inglés se
 * busca también. Con varias palabras, todas deben aparecer en el nombre.
 */
export function searchExercises<T extends { exercise: Exercise }>(
  query: string,
  items: readonly T[],
  nameOf: (e: Exercise) => string,
  ownGear: readonly GearOption[] = [],
): SearchGroups<T> {
  const terms = searchText(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return { byGear: [], byName: [] };
  const gears = matchGear(query, ownGear);
  const used = new Set<string>();
  const byGear: SearchGroups<T>['byGear'] = [];
  for (const gear of gears) {
    const list = items.filter((o) => !used.has(o.exercise.id) && (requiredGear(o.exercise) ?? []).includes(gear.code));
    if (list.length === 0) continue;
    for (const o of list) used.add(o.exercise.id);
    byGear.push({ gear, items: list });
  }
  const byName = items.filter((o) => {
    if (used.has(o.exercise.id)) return false;
    const names = searchText(`${nameOf(o.exercise)} ${o.exercise.name}`);
    return terms.every((t) => names.includes(t));
  });
  return { byGear, byName };
}
