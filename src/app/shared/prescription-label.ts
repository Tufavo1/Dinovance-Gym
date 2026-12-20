/** Lo mínimo de un ejercicio de la rutina que hace falta para escribir su prescripción. */
export interface PrescriptionLike {
  sets: number;
  reps_min: number;
  reps_max: number;
  rest_seconds: number;
  notes: string | null;
  rir_min?: number | null;
  rir_max?: number | null;
}

/** Ejercicio por tiempo (plancha, estiramientos, cardio): se guarda como 1 repetición y la indicación va en las notas. */
export function isTimedExercise(e: Pick<PrescriptionLike, 'reps_min' | 'reps_max'>): boolean {
  return e.reps_min === 1 && e.reps_max === 1;
}

function lastSentence(text: string): string {
  const parts = text.split('. ');
  return parts[parts.length - 1];
}

/** "20-30 s" o "2 min" a partir de una nota como "Mantén 20 a 30 segundos"; null si no hay tiempo reconocible. */
function timeFromNote(note: string): string | null {
  const m = /(\d+)(?:\s*(?:a|-|–)\s*(\d+))?\s*(segundos|seg|s|minutos|min)\b/i.exec(note);
  if (!m) return null;
  const unit = /^m/i.test(m[3]) ? 'min' : 's';
  return `${m[1]}${m[2] ? `-${m[2]}` : ''} ${unit}`;
}

/** Titular de la tarjeta: "3 series de 8 a 10" o "3 series de 30 s". */
export function setsLabel(e: PrescriptionLike): string {
  const series = `${e.sets} ${e.sets === 1 ? 'serie' : 'series'}`;
  if (isTimedExercise(e) && e.notes) {
    const time = timeFromNote(lastSentence(e.notes));
    if (time) return `${series} de ${time}`;
    return e.sets > 1 ? `${series} · ${lastSentence(e.notes)}` : lastSentence(e.notes);
  }
  const reps = e.reps_min === e.reps_max ? `${e.reps_min}` : `${e.reps_min} a ${e.reps_max}`;
  return `${series} de ${reps}`;
}

/** "1 min" o "1 min 30 s". */
export function restLabel(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}

/** Detalle que se ve al abrir la tarjeta: descanso y cuánto margen dejar, sin siglas. */
export function detailLabel(e: PrescriptionLike): string {
  const parts: string[] = [];
  if (e.rest_seconds > 0) parts.push(`Descanso ${restLabel(e.rest_seconds)}`);
  if (!isTimedExercise(e) && typeof e.rir_min === 'number' && typeof e.rir_max === 'number') {
    const same = e.rir_min === e.rir_max;
    parts.push(
      same
        ? `Termina con ${e.rir_min} ${e.rir_min === 1 ? 'repetición' : 'repeticiones'} de reserva`
        : `Termina con ${e.rir_min} a ${e.rir_max} repeticiones de reserva`,
    );
  }
  return parts.join(' · ');
}
