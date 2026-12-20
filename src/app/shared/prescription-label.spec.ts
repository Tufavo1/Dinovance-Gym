import { detailLabel, isTimedExercise, restLabel, setsLabel, type PrescriptionLike } from './prescription-label';

const base: PrescriptionLike = { sets: 3, reps_min: 8, reps_max: 10, rest_seconds: 90, notes: null };

describe('prescription-label', () => {
  it('series y repeticiones en rango', () => {
    expect(setsLabel(base)).toBe('3 series de 8 a 10');
  });
  it('repeticiones fijas y una sola serie', () => {
    expect(setsLabel({ ...base, sets: 1, reps_min: 12, reps_max: 12 })).toBe('1 serie de 12');
  });
  it('ejercicio por tiempo: segundos, rango y minutos', () => {
    const t = (notes: string, sets = 3) => setsLabel({ ...base, sets, reps_min: 1, reps_max: 1, notes });
    expect(t('Mantén 30 segundos por lado, sin rebotes')).toBe('3 series de 30 s');
    expect(t('Mantén 20 a 30 segundos')).toBe('3 series de 20-30 s');
    expect(t('Camina 10 minutos', 1)).toBe('1 serie de 10 min');
  });
  it('por tiempo sin tiempo reconocible usa la indicación tal cual', () => {
    expect(setsLabel({ ...base, sets: 1, reps_min: 1, reps_max: 1, notes: 'A ritmo cómodo' })).toBe('A ritmo cómodo');
    expect(setsLabel({ ...base, sets: 2, reps_min: 1, reps_max: 1, notes: 'A ritmo cómodo' })).toBe(
      '2 series · A ritmo cómodo',
    );
  });
  it('detecta el ejercicio por tiempo', () => {
    expect(isTimedExercise({ reps_min: 1, reps_max: 1 })).toBe(true);
    expect(isTimedExercise({ reps_min: 8, reps_max: 10 })).toBe(false);
  });
  it('descanso legible', () => {
    expect(restLabel(45)).toBe('45 s');
    expect(restLabel(60)).toBe('1 min');
    expect(restLabel(90)).toBe('1 min 30 s');
  });
  it('detalle sin siglas de esfuerzo', () => {
    const d = detailLabel({ ...base, rir_min: 1, rir_max: 2 });
    expect(d).toBe('Descanso 1 min 30 s · Termina con 1 a 2 repeticiones de reserva');
    expect(d).not.toMatch(/RIR/);
    expect(detailLabel({ ...base, rir_min: 2, rir_max: 2 })).toContain('2 repeticiones de reserva');
    expect(detailLabel({ ...base, rir_min: 1, rir_max: 1 })).toContain('1 repetición de reserva');
  });
  it('detalle vacío sin descanso ni margen', () => {
    expect(detailLabel({ ...base, rest_seconds: 0 })).toBe('');
  });
  it('en ejercicios por tiempo no habla de repeticiones de reserva', () => {
    expect(detailLabel({ ...base, reps_min: 1, reps_max: 1, rir_min: 1, rir_max: 2, rest_seconds: 30 })).toBe(
      'Descanso 30 s',
    );
  });
});
