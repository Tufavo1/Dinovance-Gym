/**
 * Lee la dosis de un paso de movilidad ("60-90 s", "10 reps", "8 reps con 2-3 s abajo") para poder guiarlo:
 * por tiempo (cuenta regresiva) o por repeticiones (botón "Listo"). Solo interpreta el texto: no cambia los datos.
 */
export type MobilityDose = { kind: 'time'; seconds: number; goal: string } | { kind: 'reps'; goal: string };

/** Pasa la dosis a palabras: rangos con "a", "reps" y "s" completos. */
function inWords(dose: string): string {
  return dose
    .replace(/(\d+)-(\d+)/g, '$1 a $2')
    .replace(/\breps\b/g, 'repeticiones')
    .replace(/(\d) s\b/g, '$1 segundos');
}

export function parseMobilityDose(dose: string): MobilityDose {
  const goal = inWords(dose.trim());
  // Solo es por tiempo si TODA la dosis son segundos ("30 s", "60-90 s").
  const time = /^(\d+)(?:-(\d+))?\s*s$/.exec(dose.trim());
  if (time) return { kind: 'time', seconds: Number(time[2] ?? time[1]), goal };
  return { kind: 'reps', goal };
}
