import { creatorFacts } from './creator-facts.component';
import { previewCreator } from './publish-preview';
import type { HealthProfile, InjuryRecord, Profile } from '../core/models';

const profile = { birth_date: '1990-01-01', gender: 'femenino', weight_kg: 62, height_cm: 168 } as Profile;
const health = {
  experience: 'intermedio',
  goal: 'hipertrofia',
  days_per_week: 4,
  pregnancy_status: 'no',
  has_medical_condition: false,
} as HealthProfile;
const injuries = [
  { id: '1', body_area: 'hombro', kind: 'lesion', status: 'activa', year: null, description: 'nota privada' },
] as InjuryRecord[];

describe('ficha del creador', () => {
  it('sin ningún dato marcado no muestra nada', () => {
    expect(creatorFacts(previewCreator([], '', profile, health, injuries))).toEqual([]);
  });
  it('muestra solo los campos elegidos', () => {
    const facts = creatorFacts(previewCreator(['peso', 'nivel'], '', profile, health, injuries));
    expect(facts.map((f) => f.label)).toEqual(['Peso', 'Nivel']);
  });
  it('lesiones: zona y estado, nunca la nota', () => {
    const text = JSON.stringify(creatorFacts(previewCreator(['lesiones'], '', profile, health, injuries)));
    expect(text).toMatch(/hombro/);
    expect(text).not.toMatch(/nota privada/);
  });
  it('el alias vacío se ve como "Anónimo"', () => {
    expect(previewCreator([], '   ', profile, health, injuries).alias).toBe('Anónimo');
  });
  it('muestra rangos tal como llegan del servidor', () => {
    const facts = creatorFacts({ edad: '30-34', peso_kg: '80-84', estatura_cm: '175-179' } as never);
    expect(facts.map((f) => f.value)).toEqual(['30-34 años', '80-84 kg', '175-179 cm']);
  });
});
