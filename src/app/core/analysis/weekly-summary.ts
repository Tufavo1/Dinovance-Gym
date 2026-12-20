import type { ExerciseRecommendation, MuscleRecommendation, WeeklyAction, WeeklyRecommendations } from './weekly-plan';

/**
 * Resumen corto de la semana para la tarjeta «Esta semana»: frases de 8 palabras o menos, con el verbo
 * claro y sin símbolos (nada de punto y coma, igual, flechas, aproximados ni «por»). Cada frase trae su
 * explicación (`detail`) para mostrarla al tocar.
 */

export interface SummaryLine {
  /** Frase corta: «Press de banca: sube 2,5 kg». */
  text: string;
  /** Explicación en lenguaje simple. */
  detail: string;
  action: WeeklyAction | 'bajar_series' | 'subir_series';
  exerciseId: string | null;
  muscleKey: string | null;
  /** Clave estable para elegir qué cambios aplicar (`ex:id` o `mu:clave`). */
  key: string;
}

export interface SummaryOptions {
  /** Modo básico: sin siglas ni datos técnicos. Por defecto sí. */
  basic?: boolean;
  /** Máximo de frases (por defecto todas). */
  limit?: number;
}

/** Palabras por frase. */
export const MAX_WORDS = 8;
/** Símbolos que no se muestran en ningún texto. */
export const FORBIDDEN_SYMBOLS = /[;=≈~→≥≤×]/;

export const exerciseKey = (id: string) => `ex:${id}`;
export const muscleKey = (key: string) => `mu:${key}`;

const STOP = new Set(['de', 'con', 'en', 'a', 'y', 'la', 'el', 'los', 'las', 'del', 'al', 'para', 'por']);
const wordCount = (t: string) => t.split(/\s+/).filter(Boolean).length;

/** Recorta el nombre a `budget` palabras sin dejar una preposición al final. */
export function shortName(name: string, budget: number): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const take = Math.max(1, budget);
  if (words.length <= take) return words.join(' ');
  const cut = words.slice(0, take);
  while (cut.length > 1 && STOP.has(cut[cut.length - 1].toLowerCase())) cut.pop();
  return cut.join(' ');
}

/** «Nombre: frase», con 8 palabras o menos. Si la frase sola es larga, se usa su versión corta. */
export function lineText(name: string, phrase: string): string {
  let p = phrase;
  if (wordCount(p) > MAX_WORDS - 1) p = p.replace(/^te quedó liviano, /, '');
  const budget = MAX_WORDS - wordCount(p);
  return `${shortName(name, budget)}: ${p}`;
}

const ORDER: Record<string, number> = {
  descarga: 0,
  bajar_series: 1,
  bajar_peso: 2,
  subir_peso: 3,
  subir_series: 4,
  subir_reps: 5,
  cambiar_ejercicio: 6,
  mantener: 7,
  sin_datos: 8,
};

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

function detailOf(r: { reason: { detail: string; technical?: string } }, basic: boolean): string {
  return !basic && r.reason.technical ? `${sentence(r.reason.detail)} ${r.reason.technical}` : r.reason.detail;
}

export function weeklySummary(recs: WeeklyRecommendations, options: SummaryOptions = {}): SummaryLine[] {
  const basic = options.basic ?? true;
  const lines: SummaryLine[] = [];

  if (recs.deload) {
    const first = recs.exercises.find((e) => e.action === 'descarga');
    lines.push({
      text: 'Haz una semana suave',
      detail:
        first?.reason.detail ??
        'Hay varias señales de cansancio. Haz una serie menos y deja 3 repeticiones en reserva. No subas nada.',
      action: 'descarga',
      exerciseId: null,
      muscleKey: null,
      key: 'deload',
    });
    return limit(lines, options.limit);
  }

  const seriesExercises = new Set(
    recs.muscles.filter((m) => m.action === 'subir_series' || m.action === 'bajar_series').map((m) => m.exerciseId),
  );
  const out: SummaryLine[] = [];
  for (const m of recs.muscles) {
    if (m.action !== 'subir_series' && m.action !== 'bajar_series') continue;
    out.push(muscleLine(m, basic));
  }
  for (const e of recs.exercises) {
    if ((e.action === 'subir_series' || e.action === 'bajar_series') && seriesExercises.has(e.exerciseId)) continue;
    out.push(exerciseLine(e, basic));
  }
  out.sort((a, b) => ORDER[a.action] - ORDER[b.action] || a.text.localeCompare(b.text, 'es'));
  lines.push(...out);
  return limit(lines, options.limit);
}

function limit(lines: SummaryLine[], n: number | undefined): SummaryLine[] {
  return n !== undefined && n >= 0 ? lines.slice(0, n) : lines;
}

function muscleLine(m: MuscleRecommendation, basic: boolean): SummaryLine {
  return {
    text: lineText(m.name, m.phrase),
    detail: detailOf(m, basic),
    action: m.action === 'subir_series' ? 'subir_series' : 'bajar_series',
    exerciseId: m.exerciseId,
    muscleKey: m.muscleKey,
    key: muscleKey(m.muscleKey),
  };
}

function exerciseLine(e: ExerciseRecommendation, basic: boolean): SummaryLine {
  return {
    text: lineText(e.name, e.phrase),
    detail: detailOf(e, basic),
    action: e.action,
    exerciseId: e.exerciseId,
    muscleKey: null,
    key: exerciseKey(e.exerciseId),
  };
}
