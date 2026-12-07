import { Injectable, inject } from '@angular/core';

import { AuthService } from './auth.service';
import { fetchAllRows } from './paginate';
import type { LoadKind, LoadSettings, LoadUnit } from './progression/load-units';
import type { ExerciseSession, ProgressionAdvice, RecordedSet } from './progression/progression';
import { SupabaseService } from './supabase.service';

interface SettingsRow {
  exercise_id: string;
  load_unit: LoadUnit;
  unit_label: string | null;
  load_kind: LoadKind;
  min_increment: number | null;
  scale_min: number | null;
  scale_max: number | null;
  start_load: number | null;
  machine_name: string | null;
}

interface SetRow {
  id?: string;
  workout_id: string;
  exercise_id: string;
  set_number: number;
  reps: number | null;
  load_value: number | null;
  load_unit: LoadUnit;
  rir: number | null;
  started_at: string;
}

interface SpecialSet {
  set_kind: RecordedSet['kind'] | null;
  shortfall_reason: string | null;
}

export interface StoredRecommendation {
  id: string;
  exercise_id: string;
  week_start: string;
  action: ProgressionAdvice['action'];
  current_value: number | null;
  suggested_value: number | null;
  load_unit: LoadUnit;
  reason: string;
  status: 'pendiente' | 'aceptada' | 'rechazada';
  decided_at: string | null;
  created_at: string;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/**
 * Cargas de la persona con sesión: configuración de cada máquina, historial por ejercicio y
 * recomendaciones. Todo pasa por RLS, así que aquí nunca llegan registros de otra persona:
 * la progresión de cada perfil solo puede basarse en sus propios datos.
 */
@Injectable({ providedIn: 'root' })
export class ProgressionService {
  private readonly sb = inject(SupabaseService).client;
  private readonly auth = inject(AuthService);

  /** Configuración de carga de todos los ejercicios que la persona definió. */
  async loadSettings(): Promise<Map<string, LoadSettings>> {
    const map = new Map<string, LoadSettings>();
    const { data, error } = await this.sb
      .from('exercise_load_settings')
      .select('exercise_id,load_unit,unit_label,load_kind,min_increment,scale_min,scale_max,start_load,machine_name');
    if (error) return map; // base sin la migración 015: se usan los valores por defecto
    for (const r of (data ?? []) as SettingsRow[]) {
      map.set(r.exercise_id, {
        unit: r.load_unit,
        unitLabel: r.unit_label,
        kind: r.load_kind,
        minIncrement: num(r.min_increment),
        scaleMin: num(r.scale_min),
        scaleMax: num(r.scale_max),
        startLoad: num(r.start_load),
        machineName: r.machine_name,
      });
    }
    return map;
  }

  async saveSettings(exerciseId: string, s: LoadSettings): Promise<void> {
    if (!this.auth.user()) throw new Error('Sin sesión');
    const { error } = await this.sb.from('exercise_load_settings').upsert(
      {
        exercise_id: exerciseId,
        load_unit: s.unit,
        unit_label: s.unit === 'otro' ? s.unitLabel?.trim() || null : null,
        load_kind: s.kind,
        min_increment: s.minIncrement,
        scale_min: s.scaleMin,
        scale_max: s.scaleMax,
        start_load: s.startLoad,
        machine_name: s.machineName?.trim() || null,
      },
      { onConflict: 'user_id,exercise_id' },
    );
    if (error) throw error;
  }

  /** Vuelve a los valores por defecto (borra la configuración; el historial no se toca). */
  async resetSettings(exerciseId: string): Promise<void> {
    const { error } = await this.sb.from('exercise_load_settings').delete().eq('exercise_id', exerciseId);
    if (error) throw error;
  }

  /**
   * Sesiones registradas de estos ejercicios, de la más antigua a la más reciente (máximo las
   * últimas `perExercise` de cada uno). Cada serie viene en la unidad en que se registró.
   */
  async sessions(exerciseIds: string[], perExercise = 8): Promise<Map<string, ExerciseSession[]>> {
    const map = new Map<string, ExerciseSession[]>();
    if (exerciseIds.length === 0) return map;
    // Las más recientes primero (hasta 6000 series), y luego se ordenan de la más antigua a la más nueva.
    const recent = await fetchAllRows<SetRow>(
      (from, to) =>
        this.sb
          .from('set_history')
          .select('id,workout_id,exercise_id,set_number,reps,load_value,load_unit,rir,started_at')
          .in('exercise_id', exerciseIds)
          .order('started_at', { ascending: false })
          .order('id')
          .range(from, to),
      6000,
    );
    const rows = recent.reverse();
    // Tipo de serie y motivo viven en set_logs: solo se leen las filas que no son "efectiva" sin motivo.
    const special = await this.specialSets(exerciseIds);
    for (const r of rows) {
      const list = map.get(r.exercise_id) ?? [];
      let session = list.find((x) => x.workoutId === r.workout_id);
      if (!session) {
        session = { workoutId: r.workout_id, date: r.started_at, unit: r.load_unit ?? 'kg', sets: [] };
        list.push(session);
        map.set(r.exercise_id, list);
      }
      const extra = r.id ? special.get(r.id) : undefined;
      session.sets.push({
        reps: r.reps,
        load: num(r.load_value),
        rir: r.rir,
        order: r.set_number,
        ...(extra?.set_kind && extra.set_kind !== 'efectiva' ? { kind: extra.set_kind } : {}),
        ...(extra?.shortfall_reason ? { shortfall: extra.shortfall_reason } : {}),
      });
    }
    for (const [id, list] of map) {
      // Dentro de cada sesión, las series van en el orden en que se hicieron.
      for (const session of list) session.sets.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      map.set(id, list.slice(-perExercise));
    }
    return map;
  }

  /** Series con tipo distinto de "efectiva" o con motivo de serie corta, por id. Base sin la 022: sin filas. */
  private async specialSets(exerciseIds: string[]): Promise<Map<string, SpecialSet>> {
    const map = new Map<string, SpecialSet>();
    try {
      const rows = await fetchAllRows<SpecialSet & { id: string }>(
        (from, to) =>
          this.sb
            .from('set_logs')
            .select('id,set_kind,shortfall_reason')
            .in('exercise_id', exerciseIds)
            .or('set_kind.neq.efectiva,shortfall_reason.not.is.null')
            .order('id')
            .range(from, to),
        6000,
      );
      for (const r of rows) map.set(r.id, r);
    } catch {
      // Sin la migración 022 todas las series se tratan como efectivas.
    }
    return map;
  }

  /** Ejercicios en los que la persona tiene series con repeticiones registradas (último año). */
  async performed(): Promise<string[]> {
    const since = new Date(Date.now() - 365 * 86_400_000).toISOString();
    const data = await fetchAllRows<{ exercise_id: string }>((from, to) =>
      this.sb
        .from('set_history')
        .select('exercise_id')
        .gte('started_at', since)
        .not('reps', 'is', null)
        .order('started_at')
        .order('id')
        .range(from, to),
    );
    return [...new Set(data.map((r) => r.exercise_id))];
  }

  /** Guarda (o actualiza si sigue pendiente) la recomendación de una semana para un ejercicio. */
  async storeRecommendation(
    exerciseId: string,
    weekStart: string,
    advice: ProgressionAdvice,
    owner: string,
  ): Promise<void> {
    const existing = await this.sb
      .from('load_recommendations')
      .select('id,status')
      .eq('user_id', owner)
      .eq('exercise_id', exerciseId)
      .eq('week_start', weekStart)
      .maybeSingle();
    if (existing.error) throw existing.error;
    if (this.auth.user()?.id !== owner) return;
    // Una recomendación ya aceptada o rechazada no se reescribe: queda como historial.
    if (existing.data && existing.data.status !== 'pendiente') return;
    const row = {
      user_id: owner,
      exercise_id: exerciseId,
      week_start: weekStart,
      action: advice.action,
      current_value: advice.currentLoad,
      suggested_value: advice.suggestedLoad,
      load_unit: advice.unit,
      reason: advice.reason.slice(0, 600),
      evidence: { ...advice.evidence, weekly_policy: 1 },
    };
    const { error } = existing.data
      ? await this.sb.from('load_recommendations').update(row).eq('id', existing.data.id).eq('status', 'pendiente')
      : await this.sb
          .from('load_recommendations')
          .upsert(row, { onConflict: 'user_id,exercise_id,week_start', ignoreDuplicates: true });
    if (error) throw error;
  }

  async recommendations(limit = 60): Promise<StoredRecommendation[]> {
    const { data, error } = await this.sb
      .from('load_recommendations')
      .select(
        'id,exercise_id,week_start,action,current_value,suggested_value,load_unit,reason,status,decided_at,created_at,evidence',
      )
      .order('week_start', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw error;
    return ((data ?? []) as (StoredRecommendation & { evidence?: { weekly_policy?: number } })[])
      .filter((r) => r.status !== 'pendiente' || r.evidence?.weekly_policy === 1)
      .map(({ evidence: _evidence, ...r }) => ({
        ...r,
        current_value: num(r.current_value),
        suggested_value: num(r.suggested_value),
      }));
  }

  /**
   * Registra la decisión de la persona. El plan de la próxima sesión se calcula con sus registros.
   */
  async decide(id: string, accepted: boolean): Promise<void> {
    const { data, error } = await this.sb
      .from('load_recommendations')
      .update({ status: accepted ? 'aceptada' : 'rechazada', decided_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'pendiente')
      .eq('evidence->>weekly_policy', '1')
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('Esta recomendación ya no está pendiente.');
  }

  /** Cargas que la persona rechazó (la recomendación más reciente de cada ejercicio). */
  async rejectedLoads(): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    const seen = new Set<string>();
    for (const r of await this.recommendations(200).catch(() => [])) {
      if (seen.has(r.exercise_id)) continue;
      seen.add(r.exercise_id);
      if (r.status === 'rechazada' && r.suggested_value !== null) map.set(r.exercise_id, r.suggested_value);
    }
    return map;
  }
}
