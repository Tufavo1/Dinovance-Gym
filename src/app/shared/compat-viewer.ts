import type { CompatViewer } from '../core/library/compatibility';
import { PLACE_PRESETS } from '../core/equipment';
import type { TrainingMode } from '../core/models';
import type { ProfileService } from '../core/profile.service';
import { ageFrom } from '../core/routine.service';

/** Quien mira una rutina: su perfil, lesiones y equipo del primer lugar donde entrena. Null si aún no hay perfil. */
export function compatViewerFrom(profiles: ProfileService, mode: TrainingMode, place?: string): CompatViewer | null {
  const health = profiles.health();
  if (!health) return null;
  const profile = profiles.profile();
  const where = place ?? health.places?.[0] ?? 'smartfit';
  return {
    profile: health,
    injuries: profiles.injuries(),
    gear: health.place_equipment?.[where] ?? PLACE_PRESETS[where] ?? [],
    age: ageFrom(profile?.birth_date ?? null),
    gender: profile?.gender ?? null,
    weightKg: profile?.weight_kg ?? null,
    trainingMode: mode,
  };
}
