import { MOBILITY_BLOCKS, SPECIFIC_LOWER, SPECIFIC_UPPER } from './mobility-protocol';
import { parseMobilityDose } from './mobility-dose';

describe('parseMobilityDose', () => {
  it('"60-90 s" es por tiempo: cuenta hasta el máximo y se dice en palabras', () => {
    expect(parseMobilityDose('60-90 s')).toEqual({ kind: 'time', seconds: 90, goal: '60 a 90 segundos' });
  });

  it('"30 s" es por tiempo', () => {
    expect(parseMobilityDose('30 s')).toEqual({ kind: 'time', seconds: 30, goal: '30 segundos' });
  });

  it('"10 reps" es por repeticiones y sin la palabra "reps"', () => {
    expect(parseMobilityDose('10 reps')).toEqual({ kind: 'reps', goal: '10 repeticiones' });
  });

  it('"8 reps con 2-3 s abajo" sigue siendo por repeticiones y dice los segundos completos', () => {
    expect(parseMobilityDose('8 reps con 2-3 s abajo')).toEqual({
      kind: 'reps',
      goal: '8 repeticiones con 2 a 3 segundos abajo',
    });
  });

  it('"12-15 por lado" y "5 por dirección" son por repeticiones con rango en palabras', () => {
    expect(parseMobilityDose('12-15 por lado')).toEqual({ kind: 'reps', goal: '12 a 15 por lado' });
    expect(parseMobilityDose('5 por dirección')).toEqual({ kind: 'reps', goal: '5 por dirección' });
  });

  it('todas las dosis del protocolo se entienden, sin símbolos ni "reps"', () => {
    const steps = [...MOBILITY_BLOCKS.flatMap((b) => b.steps), SPECIFIC_UPPER.extra, SPECIFIC_LOWER.extra];
    for (const s of steps) {
      const d = parseMobilityDose(s.dose);
      expect(d.goal.length, s.dose).toBeGreaterThan(0);
      expect(d.goal, s.dose).not.toMatch(/\breps?\b|[;=≈~→≥≤×]|\d-\d/);
      if (d.kind === 'time') expect(d.seconds).toBeGreaterThan(0);
    }
  });
});
