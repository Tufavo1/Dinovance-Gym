import { TestBed } from '@angular/core/testing';

import { AuthService } from './auth.service';
import { ExerciseClearanceService } from './exercise-clearance.service';
import { ExerciseService } from './exercise.service';
import { localStore } from './local-store';
import type { Exercise, HealthProfile } from './models';
import { ProfileService } from './profile.service';
import { ProgressionService } from './progression.service';
import { RoutineService, SafetyBlockError, type StoredRoutine } from './routine.service';
import { SupabaseService } from './supabase.service';

const ex = (id: string): Exercise => ({
  id,
  name: id,
  category: 'strength',
  level: 'beginner',
  force_type: 'push',
  mechanic: 'compound',
  equipment: 'machine',
  primary_muscles: ['chest'],
  secondary_muscles: [],
  instructions: [],
  images: [],
});

const STORED: StoredRoutine = {
  id: 'r1',
  name: 'Mi rutina',
  goal: 'ganar_musculo',
  place: 'smartfit',
  notes: 'Nota 1\nNota 2',
  is_active: false,
  days_per_week: 2,
  created_at: '2026-01-01T00:00:00Z',
  routine_days: [
    {
      id: 'd1',
      day_index: 1,
      name: 'Día 1',
      estimated_minutes: 45,
      objective: 'Fuerza',
      routine_exercises: [
        {
          id: 'e1',
          exercise_id: 'press',
          position: 1,
          sets: 3,
          reps_min: 8,
          reps_max: 10,
          rest_seconds: 90,
          notes: 'Pausa abajo',
          rir_min: 1,
          rir_max: 1,
          tempo: null,
          rationale: null,
          prescription: {
            role: 'compuesto_principal',
            set_plan: [
              { kind: 'efectiva', reps: [8, 10], rir: 1, rest_sec: 90, counts_as_volume: true },
              { kind: 'drop', reps: [6, 12], rir: 1, load_pct: 0.75, rest_sec: 0, counts_as_volume: false },
            ],
            rir_target: [1, 1],
            rule_ids: ['R-04', 'R-08'],
            engine_version: '2.0.0',
          },
        },
      ],
    },
    {
      id: 'd2',
      day_index: 2,
      name: 'Día 2',
      estimated_minutes: 30,
      objective: null,
      routine_exercises: [
        {
          id: 'e2',
          exercise_id: 'press',
          position: 1,
          sets: 2,
          reps_min: 12,
          reps_max: 15,
          rest_seconds: 60,
          notes: null,
          rir_min: 2,
          rir_max: 3,
          prescription: null,
        },
      ],
    },
  ],
};

describe('RoutineService.updateRoutine / toEditable', () => {
  const rpc = vi.fn();
  const maybeSingle = vi.fn();
  let service: RoutineService;
  let health: HealthProfile | null;

  beforeEach(() => {
    vi.resetAllMocks();
    rpc.mockResolvedValue({ error: null });
    health = null;
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user: () => ({ id: 'u1' }) } },
        {
          provide: ExerciseService,
          useValue: {
            ensureLoaded: async () => undefined,
            exercises: () => [ex('press'), ex('row')],
            contraindications: () => [],
            seed: vi.fn(),
          },
        },
        {
          provide: ProfileService,
          useValue: { health: () => health, injuries: () => [], profile: () => null },
        },
        { provide: ProgressionService, useValue: {} },
        {
          provide: SupabaseService,
          useValue: {
            client: { rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }) },
          },
        },
      ],
    });
    service = TestBed.inject(RoutineService);
  });

  afterEach(() => localStore.remove('routine.u1'));

  it('toEditable conserva el id de cada día, RIR, drop set, notas y el nombre', () => {
    const r = service.toEditable(STORED);
    expect(r.name).toBe('Mi rutina');
    expect(r.days.map((d) => d.dayId)).toEqual(['d1', 'd2']);
    expect(r.days[0].exercises[0]).toMatchObject({ rir_min: 1, rir_max: 1, notes: 'Pausa abajo' });
    expect(r.days[0].exercises[0].set_plan?.some((s) => s.kind === 'drop')).toBe(true);
  });

  it('ida y vuelta: toEditable -> sin cambios -> updateRoutine envía el mismo contenido', async () => {
    await service.updateRoutine('r1', service.toEditable(STORED));

    expect(rpc).toHaveBeenCalledTimes(1);
    const [fn, args] = rpc.mock.calls[0];
    expect(fn).toBe('update_routine');
    expect(args.p_routine_id).toBe('r1');
    const sent = args.p_routine;
    expect(sent).toMatchObject({
      name: 'Mi rutina',
      goal: 'ganar_musculo',
      place: 'smartfit',
      notes: 'Nota 1\nNota 2',
    });
    expect(sent.days.map((d: { id: string }) => d.id)).toEqual(['d1', 'd2']);
    expect('dayId' in sent.days[0]).toBe(false);

    // Lo enviado equivale a lo guardado, campo a campo.
    sent.days.forEach((d: Record<string, unknown>, i: number) => {
      const orig = STORED.routine_days[i];
      expect(d).toMatchObject({
        day_index: orig.day_index,
        name: orig.name,
        estimated_minutes: orig.estimated_minutes,
      });
      const exs = d['exercises'] as Record<string, unknown>[];
      exs.forEach((e, j) => {
        const o = orig.routine_exercises[j];
        expect(e).toMatchObject({
          exercise_id: o.exercise_id,
          sets: o.sets,
          reps_min: o.reps_min,
          reps_max: o.reps_max,
          rest_seconds: o.rest_seconds,
          notes: o.notes,
          rir_min: o.rir_min,
          rir_max: o.rir_max,
        });
        expect(e['prescription'] ?? null).toEqual(o.prescription ?? null);
      });
    });
  });

  it('un día nuevo se envía sin id y uno quitado simplemente no viaja', async () => {
    const r = service.toEditable(STORED);
    const edited = {
      ...r,
      days: [
        { ...r.days[0], name: 'Renombrado', day_index: 2 },
        { ...r.days[1], dayId: undefined, day_index: 1, name: 'Nuevo' },
      ],
    };
    await service.updateRoutine('r1', edited);
    const days = rpc.mock.calls[0][1].p_routine.days;
    expect(days[0]).toMatchObject({ id: 'd1', day_index: 2, name: 'Renombrado' });
    expect('id' in days[1]).toBe(false);
    await service.updateRoutine('r1', { ...r, days: [r.days[1]] });
    expect(rpc.mock.calls[1][1].p_routine.days.map((d: { id: string }) => d.id)).toEqual(['d2']);
  });

  it('con la misma validación de seguridad que saveManual: un plan bloqueado no se guarda', async () => {
    health = { pregnancy_status: 'no', has_medical_condition: false, experience: 'principiante' } as HealthProfile;
    const r = service.toEditable(STORED);
    const bad = {
      ...r,
      days: [{ ...r.days[0], exercises: [{ ...r.days[0].exercises[0], exercise_id: 'no-existe' }] }],
    };
    await expect(service.updateRoutine('r1', bad)).rejects.toBeInstanceOf(SafetyBlockError);
    expect(rpc).not.toHaveBeenCalled();
    await expect(service.saveManual(bad)).rejects.toBeInstanceOf(SafetyBlockError);
  });

  it('propaga el error de la base', async () => {
    rpc.mockResolvedValue({ error: { code: 'P0002', message: 'Rutina no encontrada' } });
    await expect(service.updateRoutine('r1', service.toEditable(STORED))).rejects.toMatchObject({ code: 'P0002' });
  });

  it('require_effort viaja por saveManual y updateRoutine y vuelve en toEditable (ida y vuelta)', async () => {
    const stored = { ...STORED, require_effort: true };
    const editable = service.toEditable(stored);
    expect(editable.require_effort).toBe(true);
    expect(service.toEditable(STORED).require_effort).toBeUndefined();

    await service.saveManual(editable);
    expect(rpc.mock.calls[0][0]).toBe('save_routine');
    expect(rpc.mock.calls[0][1].p_routine.require_effort).toBe(true);
    await service.updateRoutine('r1', editable);
    expect(rpc.mock.calls[1][0]).toBe('update_routine');
    expect(rpc.mock.calls[1][1].p_routine.require_effort).toBe(true);
  });

  it('las notas largas de una plantilla (hasta 300 caracteres) viajan completas', async () => {
    const long = 'n'.repeat(300);
    const r = service.toEditable(STORED);
    const withNote = { ...r, days: [{ ...r.days[0], exercises: [{ ...r.days[0].exercises[0], notes: long }] }] };
    await service.saveManual(withNote);
    expect(rpc.mock.calls[0][1].p_routine.days[0].exercises[0].notes).toBe(long);
  });

  it('ERR-005: si la copia local no se puede refrescar tras guardar, queda marcada como desactualizada', async () => {
    localStore.set('routine.u1', { routine: STORED, exercises: [] });
    maybeSingle.mockRejectedValue(new Error('sin red'));
    await service.updateRoutine('r1', service.toEditable(STORED));
    expect(service.snapshotStale()).toBe(true);
    // La copia vieja ya no se ofrece como si estuviera al día.
    expect(localStore.get('routine.u1')).toBeNull();
    maybeSingle.mockResolvedValue({ data: STORED, error: null, status: 200 });
    await service.loadActive();
    expect(service.snapshotStale()).toBe(false);
  });
});

describe('RoutineService.assertSafe con autorizaciones de un profesional', () => {
  const rpc = vi.fn();
  const list = vi.fn();
  let service: RoutineService;

  const rope: Exercise = { ...ex('rope'), name: 'Rope Climb' };
  const routineWith = (id: string) => {
    const r = service.toEditable(STORED);
    return { ...r, days: [{ ...r.days[0], exercises: [{ ...r.days[0].exercises[0], exercise_id: id }] }] };
  };

  beforeEach(() => {
    vi.resetAllMocks();
    rpc.mockResolvedValue({ error: null });
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user: () => ({ id: 'u1' }) } },
        {
          provide: ExerciseService,
          useValue: {
            ensureLoaded: async () => undefined,
            exercises: () => [ex('press'), rope],
            contraindications: () => [],
            seed: vi.fn(),
          },
        },
        {
          provide: ProfileService,
          useValue: {
            health: () => ({
              pregnancy_status: 'embarazada',
              has_medical_condition: false,
              experience: 'principiante',
            }),
            injuries: () => [],
            profile: () => null,
          },
        },
        { provide: ProgressionService, useValue: {} },
        { provide: ExerciseClearanceService, useValue: { list } },
        { provide: SupabaseService, useValue: { client: { rpc } } },
      ],
    });
    service = TestBed.inject(RoutineService);
  });

  it('sin autorización el ejercicio bloqueado por embarazo no se guarda (y no se consulta nada si no hay bloqueo)', async () => {
    list.mockResolvedValue(new Set<string>());
    await expect(service.saveManual(routineWith('rope'))).rejects.toBeInstanceOf(SafetyBlockError);
    expect(rpc).not.toHaveBeenCalled();
    list.mockClear();
    await service.saveManual(routineWith('press'));
    expect(list).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('save_routine', expect.anything());
  });

  it('con autorización activa saveManual y updateRoutine guardan (la base vuelve a comprobar)', async () => {
    list.mockResolvedValue(new Set(['rope']));
    await service.saveManual(routineWith('rope'));
    await service.updateRoutine('r1', routineWith('rope'));
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(['save_routine', 'update_routine']);
  });

  it('la autorización de otro ejercicio no levanta el bloqueo', async () => {
    list.mockResolvedValue(new Set(['press']));
    await expect(service.saveManual(routineWith('rope'))).rejects.toBeInstanceOf(SafetyBlockError);
  });

  it('si no se pueden leer las autorizaciones se conserva el bloqueo', async () => {
    list.mockRejectedValue(new Error('sin red'));
    await expect(service.saveManual(routineWith('rope'))).rejects.toBeInstanceOf(SafetyBlockError);
    expect(rpc).not.toHaveBeenCalled();
  });
});
