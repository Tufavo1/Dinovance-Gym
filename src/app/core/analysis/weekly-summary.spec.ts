import { weeklySummary, shortName, lineText, FORBIDDEN_SYMBOLS, MAX_WORDS } from './weekly-summary';
import type { ExerciseRecommendation, MuscleRecommendation, WeeklyRecommendations } from './weekly-plan';

const reason = (text: string, technical?: string) => ({
  code: 'x',
  text,
  detail: `${text} Detalle simple`,
  ...(technical ? { technical } : {}),
});

function exRec(over: Partial<ExerciseRecommendation>): ExerciseRecommendation {
  return {
    exerciseId: 'e',
    name: 'Ejercicio',
    muscle: null,
    action: 'mantener',
    reason: reason('Mantén.'),
    evidence: [],
    confidence: 'media',
    effort: 'justo',
    phrase: 'mantén',
    ...over,
  };
}

const muRec = (over: Partial<MuscleRecommendation>): MuscleRecommendation => ({
  muscleKey: 'shoulders',
  name: 'Hombros',
  action: 'subir_series',
  amount: { sets: 1 },
  exerciseId: 'e5',
  weeklySets: 9,
  range: [8, 14],
  reason: reason('Agrega 1 serie.'),
  evidence: [],
  confidence: 'media',
  phrase: 'agrega 1 serie',
  ...over,
});

describe('weeklySummary', () => {
  const recs: WeeklyRecommendations = {
    weekStart: '2026-03-02',
    deload: false,
    exercises: [
      exRec({ exerciseId: 'e1', name: 'Curl', action: 'mantener', phrase: 'mantén' }),
      exRec({ exerciseId: 'e2', name: 'Press de banca', action: 'subir_peso', phrase: 'sube 2,5 kg' }),
      exRec({ exerciseId: 'e3', name: 'Remo', action: 'subir_reps', phrase: 'suma 1 repetición' }),
      exRec({
        exerciseId: 'e4',
        name: 'Sentadilla',
        action: 'subir_peso',
        phrase: 'te quedó liviano, sube 5 kg',
        reason: reason('Te quedó liviano.', 'RIR medio 4 con objetivo 1 a 2.'),
      }),
      exRec({ exerciseId: 'e5', name: 'Elevaciones laterales', action: 'subir_series', phrase: 'agrega 1 serie' }),
      exRec({ exerciseId: 'e6', name: 'Jalón', action: 'sin_datos', phrase: 'anota el esfuerzo' }),
    ],
    muscles: [muRec({})],
  };

  it('frases cortas, con verbo y ordenadas: primero lo que sube peso', () => {
    const lines = weeklySummary(recs);
    expect(lines.map((l) => l.text)).toEqual([
      'Press de banca: sube 2,5 kg',
      'Sentadilla: te quedó liviano, sube 5 kg',
      'Hombros: agrega 1 serie',
      'Remo: suma 1 repetición',
      'Curl: mantén',
      'Jalón: anota el esfuerzo',
    ]);
    for (const l of lines) {
      expect(l.text.split(/\s+/).length).toBeLessThanOrEqual(MAX_WORDS);
      expect(l.text + l.detail).not.toMatch(FORBIDDEN_SYMBOLS);
    }
  });

  it('no repite la línea de series del ejercicio cuando ya está la del músculo', () => {
    expect(weeklySummary(recs).filter((l) => /Elevaciones/.test(l.text))).toHaveLength(0);
  });

  it('el modo básico no muestra datos técnicos; el avanzado sí', () => {
    const basic = weeklySummary(recs, { basic: true }).find((l) => l.text.startsWith('Sentadilla'))!;
    const advanced = weeklySummary(recs, { basic: false }).find((l) => l.text.startsWith('Sentadilla'))!;
    expect(basic.detail).not.toContain('RIR');
    expect(advanced.detail).toContain('RIR medio 4');
  });

  it('recorta nombres largos sin dejar una preposición al final', () => {
    expect(shortName('Sentadilla con barra libre', 2)).toBe('Sentadilla');
    expect(shortName('Press de banca inclinado con mancuernas', 3)).toBe('Press de banca');
    expect(lineText('Press de banca inclinado con mancuernas', 'te quedó liviano, sube 5 kg')).toBe(
      'Press: te quedó liviano, sube 5 kg',
    );
    expect(
      lineText('Press de banca inclinado con mancuernas', 'te quedó liviano, añade 2,5 kg de lastre').split(/\s+/)
        .length,
    ).toBeLessThanOrEqual(8);
  });

  it('la descarga se resume en una sola frase', () => {
    const lines = weeklySummary({ ...recs, deload: true });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ text: 'Haz una semana suave', action: 'descarga', key: 'deload' });
  });

  it('respeta el límite', () => {
    expect(weeklySummary(recs, { limit: 2 })).toHaveLength(2);
  });
});
