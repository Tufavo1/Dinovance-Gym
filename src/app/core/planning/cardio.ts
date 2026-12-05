/**
 * Progresión de carrera (fase 7). TypeScript puro y determinista, sin Angular. No muta la entrada.
 * Prioridad: C4 (sin carreras en ventana) > C3 (dolor, seguridad) > C2 (fuerza en aumento) > C1.
 */

export interface RunLog {
  /** Fecha ISO (YYYY-MM-DD). */
  date: string;
  minutes: number;
  distance_km?: number | null;
  rpe?: number | null;
}

export interface RunPlanInput {
  today: string;
  history: readonly RunLog[];
  strength_volume_increasing: boolean;
  pain_lower_body: boolean;
}

export interface RunPlan {
  max_distance_km: number | null;
  max_minutes: number;
  rule: string;
  evidence: string[];
  justification: string;
}

/** Ventana de carreras consideradas: [hoy - 30 días, hoy], inclusiva. */
const WINDOW_DAYS = 30;
/** C1 (R-12): tope de aumento sobre la carrera más larga de la ventana, en %. */
const MAX_INCREASE_PCT = 110;
/** C2 (R-11): con fuerza en aumento no se permite aumento de carrera. */
const STRENGTH_PCT = 100;
/** C3: con dolor de tren inferior se reduce al 80 % y no se progresa. */
const PAIN_PCT = 80;
/** C4: inicio conservador sin carreras recientes. */
const START_MINUTES = 20;

export const CARDIO_RULES: Record<string, { description: string; evidence: string[] }> = {
  C1: { description: 'Máximo +10 % sobre la carrera más larga de los últimos 30 días.', evidence: ['R-12'] },
  C2: { description: 'Fuerza en aumento: la carrera no crece (x1,0 sobre la más larga).', evidence: ['R-11'] },
  C3: { description: 'Dolor de tren inferior: 80 % de la más larga y sin progresar.', evidence: ['R-12'] },
  C4: { description: 'Sin carreras en 30 días: inicio de 20 minutos, sin distancia.', evidence: ['R-12'] },
};

const dayNumber = (iso: string): number => {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Math.floor(Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1) / 86_400_000);
};

const fmt = (n: number): string => String(n).replace('.', ',');

function result(
  rule: keyof typeof CARDIO_RULES & string,
  max_distance_km: number | null,
  max_minutes: number,
  justification: string,
): RunPlan {
  return {
    max_distance_km,
    max_minutes,
    rule,
    evidence: [...(CARDIO_RULES[rule]?.evidence ?? [])],
    justification,
  };
}

/** Tope de la próxima carrera. Distancia redondeada a 0,1 km y minutos al entero. */
export function planNextRun(input: RunPlanInput): RunPlan {
  const today = dayNumber(input.today);
  const recent = input.history.filter((r) => {
    const age = today - dayNumber(r.date);
    return age >= 0 && age <= WINDOW_DAYS;
  });
  if (!recent.length) {
    return result(
      'C4',
      null,
      START_MINUTES,
      `Sin carreras en los últimos ${WINDOW_DAYS} días: empieza con ${START_MINUTES} minutos a ritmo cómodo, sin distancia.`,
    );
  }

  const longestMin = Math.max(...recent.map((r) => r.minutes));
  const dists = recent.flatMap((r) =>
    r.distance_km !== null && r.distance_km !== undefined && r.distance_km > 0 ? [r.distance_km] : [],
  );
  const longestKm = dists.length ? Math.max(...dists) : null;

  const scale = (pct: number) => ({
    km: longestKm === null ? null : Math.round((longestKm * pct) / 10) / 10,
    min: Math.round((longestMin * pct) / 100),
  });
  const longestText = longestKm === null ? `${longestMin} min` : `${fmt(longestKm)} km (${longestMin} min)`;

  if (input.pain_lower_body) {
    const s = scale(PAIN_PCT);
    return result(
      'C3',
      s.km,
      s.min,
      `Dolor de tren inferior: máximo ${PAIN_PCT} % de tu carrera más larga (${longestText}) y no progresar hasta que ceda.`,
    );
  }
  if (input.strength_volume_increasing) {
    const s = scale(STRENGTH_PCT);
    return result(
      'C2',
      s.km,
      s.min,
      `La cantidad de series de fuerza está subiendo: la carrera no aumenta; máximo igual a tu más larga (${longestText}).`,
    );
  }
  const s = scale(MAX_INCREASE_PCT);
  return result(
    'C1',
    s.km,
    s.min,
    `Tu carrera más larga de ${WINDOW_DAYS} días fue ${longestText}: aumento máximo de 10 %.`,
  );
}
