import { ENGINE_VERSION, type SetSpec } from '../prescription/set-plan';
import type { GeneratedExercise } from '../routine/generator';
import { parseStoredPrescription, toStoredPrescription, withPrescription } from './prescription-io';

const SPEC: SetSpec = { kind: 'efectiva', reps: [8, 12], rir: 2, rest_sec: 90, counts_as_volume: true };
const GEN: GeneratedExercise = {
  exercise_id: 'press',
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  notes: null,
  role: 'compuesto_principal',
  set_plan: [SPEC, SPEC, SPEC],
  rir_target: [2, 3],
  rule_ids: ['R-04'],
};

describe('prescription-io', () => {
  it('guarda rol, plan de series, RIR objetivo, reglas y versión del motor', () => {
    expect(toStoredPrescription(GEN)).toEqual({
      role: 'compuesto_principal',
      set_plan: [SPEC, SPEC, SPEC],
      rir_target: [2, 3],
      rule_ids: ['R-04'],
      engine_version: ENGINE_VERSION,
    });
  });

  it('sin prescripción estructurada (rutina manual) no añade la clave', () => {
    const manual: GeneratedExercise = { ...GEN, role: undefined, set_plan: undefined, rir_target: undefined };
    expect(toStoredPrescription(manual)).toBeNull();
    expect('prescription' in withPrescription(manual)).toBe(false);
    expect(withPrescription(GEN).prescription?.engine_version).toBe(ENGINE_VERSION);
  });

  it('ida y vuelta: lo guardado se lee igual', () => {
    expect(parseStoredPrescription(JSON.parse(JSON.stringify(toStoredPrescription(GEN))))).toEqual(
      toStoredPrescription(GEN),
    );
  });

  it('rechaza (null) lo que no tiene la forma esperada', () => {
    for (const bad of [
      null,
      [],
      'x',
      {},
      { role: 'a', set_plan: [], rir_target: [2, 3], rule_ids: [], engine_version: '2' },
      { role: 'a', set_plan: [{ kind: 'otra' }], rir_target: [2, 3], rule_ids: [], engine_version: '2' },
      { role: 'a', set_plan: [SPEC], rir_target: [3, 2], rule_ids: [], engine_version: '2' },
      { role: 'a', set_plan: [SPEC], rir_target: [2, 3], rule_ids: [1], engine_version: '2' },
    ]) {
      expect(parseStoredPrescription(bad)).toBeNull();
    }
  });
});
