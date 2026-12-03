/**
 * AdaptationService (fase 6b): puente entre la base y el motor. Cliente de Supabase y servicios vecinos
 * simulados; el motor (funciones puras) es el REAL. Datos 100 % sintéticos.
 *
 * Contrato que fija este spec (varios puntos pueden estar en rojo hasta que backend los implemente):
 *  - recordDecisions: una sola inserción con filas recortadas a los límites de la tabla; vacío = sin llamada.
 *  - syncDecisions: idempotente; si el insert devuelve 23505 (otra pestaña/dispositivo ya la guardó) NO falla,
 *    no cuenta esas decisiones y no reintenta; cualquier otro error sí se propaga; llamadas simultáneas comparten
 *    una sola ejecución.
 *  - decide: solo cambia status y decided_at de una propuesta propia.
 *  - planFor: la duración del mesociclo sale del perfil (programme.mesocycleWeeks), no de una constante.
 */
import { TestBed } from '@angular/core/testing';

import { AdaptationService, type ExerciseDecision } from './adaptation.service';
import { AuthService } from './auth.service';
import { ExerciseService } from './exercise.service';
import { ProfileService } from './profile.service';
import { ProgressionService } from './progression.service';
import { RoutineService } from './routine.service';
import { SupabaseService } from './supabase.service';

const UID = '00000000-0000-4000-a000-0000000000a9';
const DAY = '00000000-0000-4000-a000-00000000d001';
const EX = 'press';
const DAY_MS = 86_400_000;
const iso = (offsetDays: number): string => new Date(Date.now() + offsetDays * DAY_MS).toISOString();

interface Reply {
  data: unknown;
  error: { code?: string; message: string } | null;
}
interface Call {
  table: string;
  op: 'select' | 'insert' | 'update';
  columns?: string;
  payload?: unknown;
  filters: [string, ...unknown[]][];
}
const ok = (data: unknown = []): Reply => ({ data, error: null });

/** Cliente mínimo de Supabase: cada consulta se registra y la responde `handler`. */
function fakeClient(handler: (c: Call) => Reply) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const call: Call = { table, op: 'select', filters: [] };
      const filt =
        (name: string) =>
        (...args: unknown[]) => {
          call.filters.push([name, ...args]);
          return builder;
        };
      const builder: Record<string, unknown> = {
        select: (cols?: string) => {
          if (call.op === 'select') call.columns = cols;
          return builder;
        },
        insert: (rows: unknown) => {
          call.op = 'insert';
          call.payload = rows;
          return builder;
        },
        update: (vals: unknown) => {
          call.op = 'update';
          call.payload = vals;
          return builder;
        },
        not: filt('not'),
        gte: filt('gte'),
        order: filt('order'),
        limit: filt('limit'),
        range: filt('range'),
        in: filt('in'),
        eq: filt('eq'),
        maybeSingle: () => Promise.resolve(handler(call)),
        then: (res: (r: Reply) => unknown, rej?: (e: unknown) => unknown) => {
          calls.push(call);
          return Promise.resolve(handler(call)).then(res, rej);
        },
      };
      return builder;
    },
  };
  return { client, calls };
}

const ITEM = {
  id: 'i1',
  exercise_id: EX,
  position: 1,
  sets: 3,
  reps_min: 8,
  reps_max: 12,
  rest_seconds: 90,
  notes: null,
  rir_min: 2,
  rir_max: 3,
  prescription: null,
};
const ROUTINE = (createdAt: string) => ({
  id: 'r1',
  name: 'Rutina',
  goal: null,
  place: null,
  notes: null,
  is_active: true,
  days_per_week: 3,
  created_at: createdAt,
  routine_days: [
    {
      id: DAY,
      routine_id: 'r1',
      day_index: 1,
      name: 'Día 1',
      routine_exercises: [ITEM, { ...ITEM, id: 'i2', exercise_id: 'bici', position: 2 }],
    },
  ],
});
const wk = (id: string, started: string) => ({
  id,
  routine_day_id: DAY,
  started_at: started,
  readiness: null,
  fatigue: null,
  session_rpe: null,
  discomfort_areas: [],
  discomfort_score: null,
});
const setsOf = (workout: string) =>
  [1, 2, 3].map((n) => ({
    workout_id: workout,
    exercise_id: EX,
    set_number: n,
    reps: 12,
    rir: 2,
    load_value: 30,
    load_unit: 'kg',
    set_kind: null,
    shortfall_reason: null,
  }));

interface World {
  workouts: ReturnType<typeof wk>[];
  /** Entrenamientos recientes sin decisiones (los que busca syncDecisions). */
  recent: ReturnType<typeof wk>[];
  recorded: Set<string>;
  insertReply?: () => Reply;
  updateReply?: () => Reply;
  routineCreatedAt?: string;
  health?: Record<string, unknown> | null;
}

function setup(w: World) {
  const world: World = { routineCreatedAt: iso(-60), health: null, ...w };
  const sb = fakeClient((c) => {
    if (c.table === 'workout_logs') {
      return ok(c.columns?.includes('readiness') ? world.workouts : world.recent);
    }
    if (c.table === 'adaptation_decisions') {
      if (c.op === 'insert') {
        const reply = world.insertReply ? world.insertReply() : ok();
        if (!reply.error) for (const r of c.payload as { workout_id: string }[]) world.recorded.add(r.workout_id);
        return reply;
      }
      if (c.op === 'update') return world.updateReply ? world.updateReply() : ok();
      if (c.columns === 'workout_id') return ok([...world.recorded].map((workout_id) => ({ workout_id })));
      return ok([]); // created_at de decisiones A5
    }
    if (c.table === 'set_logs') return ok(world.workouts.flatMap((x) => setsOf(x.id)));
    return ok([]); // exercise_ratings
  });
  const health = world.health;
  TestBed.configureTestingModule({
    providers: [
      { provide: SupabaseService, useValue: { client: sb.client } },
      { provide: AuthService, useValue: { user: () => ({ id: UID }) } },
      {
        provide: RoutineService,
        useValue: { loadActive: async () => ({ routine: ROUTINE(world.routineCreatedAt!), offline: false }) },
      },
      {
        provide: ExerciseService,
        useValue: {
          ensureLoaded: async () => undefined,
          byId: () =>
            new Map([
              [EX, { id: EX, category: 'strength', mechanic: 'compound', primary_muscles: ['chest'] }],
              ['bici', { id: 'bici', category: 'cardio', mechanic: null, primary_muscles: [] }],
            ]),
          areaMuscles: () => [],
        },
      },
      {
        provide: ProfileService,
        useValue: { load: async () => undefined, health: () => health, profile: () => null, injuries: () => [] },
      },
      { provide: ProgressionService, useValue: { loadSettings: async () => new Map() } },
    ],
  });
  return { svc: TestBed.inject(AdaptationService), calls: sb.calls, world };
}
const inserts = (calls: Call[]) => calls.filter((c) => c.table === 'adaptation_decisions' && c.op === 'insert');

const decision = (o: Partial<ExerciseDecision> = {}): ExerciseDecision => ({
  exercise_id: EX,
  kind: 'subir_carga',
  rule: 'A2',
  scope: 'proxima',
  engine_version: '2.0.0',
  data_used: { sessions: 2 },
  previous: { load: 30 },
  change: { load: 32.5 },
  justification: 'Subió la carga.',
  ...o,
});

describe('AdaptationService.recordDecisions', () => {
  it('guarda todas las decisiones en UNA sola inserción como propuestas ligadas al entrenamiento', async () => {
    const { svc, calls } = setup({ workouts: [], recent: [], recorded: new Set() });
    await svc.recordDecisions('w1', [decision(), decision({ kind: 'mantener', rule: 'A0' })]);
    expect(inserts(calls).length).toBe(1);
    const rows = inserts(calls)[0]!.payload as Record<string, unknown>[];
    expect(rows.length).toBe(2);
    expect(rows[0]).toMatchObject({
      exercise_id: EX,
      workout_id: 'w1',
      kind: 'subir_carga',
      status: 'propuesta',
      scope: 'proxima',
    });
  });

  it('no llama a la base con una lista vacía', async () => {
    const { svc, calls } = setup({ workouts: [], recent: [], recorded: new Set() });
    await svc.recordDecisions('w1', []);
    expect(inserts(calls).length).toBe(0);
  });

  it('recorta a los límites de la tabla (rule 10, justification 600, engine_version 20) y sustituye jsonb enormes', async () => {
    const { svc, calls } = setup({ workouts: [], recent: [], recorded: new Set() });
    await svc.recordDecisions('w1', [
      decision({
        rule: 'ABCDEFGHIJKLMNOP',
        justification: 'x'.repeat(900),
        engine_version: '1'.repeat(40),
        data_used: { grande: 'a'.repeat(7000) },
      }),
    ]);
    const row = (inserts(calls)[0]!.payload as Record<string, unknown>[])[0]!;
    expect((row['rule'] as string).length).toBe(10);
    expect((row['justification'] as string).length).toBe(600);
    expect((row['engine_version'] as string).length).toBe(20);
    expect(row['data_used']).toEqual({ truncado: true });
  });

  it('no envía user_id (lo pone la base con auth.uid()) y propaga los errores', async () => {
    const { svc, calls } = setup({
      workouts: [],
      recent: [],
      recorded: new Set(),
      insertReply: () => ({ data: null, error: { code: '42501', message: 'denegado' } }),
    });
    await expect(svc.recordDecisions('w1', [decision()])).rejects.toMatchObject({ code: '42501' });
    expect((inserts(calls)[0]!.payload as Record<string, unknown>[])[0]).not.toHaveProperty('user_id');
  });
});

describe('AdaptationService.syncDecisions', () => {
  const world = (): World => ({
    workouts: [wk('w0', iso(-3)), wk('w1', iso(-1))],
    recent: [wk('w1', iso(-1))],
    recorded: new Set(),
  });

  it('guarda las decisiones de un entrenamiento reciente sin ellas', async () => {
    const { svc, calls } = setup(world());
    const n = await svc.syncDecisions();
    expect(n).toBeGreaterThan(0);
    expect(inserts(calls).length).toBe(1);
    const rows = inserts(calls)[0]!.payload as {
      workout_id: string;
      exercise_id: string;
      kind: string;
      status: string;
    }[];
    expect(rows.every((r) => r.workout_id === 'w1' && r.exercise_id === EX && r.status === 'propuesta')).toBe(true);
    expect(rows.some((r) => r.kind === 'subir_carga')).toBe(true);
  });

  it('es idempotente: con decisiones ya guardadas devuelve 0 y no inserta', async () => {
    const w = world();
    const { svc, calls } = setup(w);
    const first = await svc.syncDecisions();
    const second = await svc.syncDecisions();
    expect(first).toBeGreaterThan(0);
    expect(second).toBe(0);
    expect(inserts(calls).length).toBe(1);
  });

  it('si el insert devuelve 23505 (ya guardadas por otro dispositivo) no falla, no cuenta y no reintenta', async () => {
    const { svc, calls } = setup({
      ...world(),
      insertReply: () => ({ data: null, error: { code: '23505', message: 'duplicate key value' } }),
    });
    await expect(svc.syncDecisions()).resolves.toBe(0);
    expect(inserts(calls).length).toBe(1);
  });

  it('cualquier otro error del insert se propaga', async () => {
    const { svc } = setup({
      ...world(),
      insertReply: () => ({ data: null, error: { code: '42501', message: 'permiso denegado' } }),
    });
    await expect(svc.syncDecisions()).rejects.toMatchObject({ code: '42501' });
  });

  it('llamadas simultáneas comparten una sola ejecución (una inserción)', async () => {
    const { svc, calls } = setup(world());
    const [a, b] = await Promise.all([svc.syncDecisions(), svc.syncDecisions()]);
    expect(a).toBe(b);
    expect(inserts(calls).length).toBe(1);
  });

  it('sin entrenamientos recientes pendientes no hace nada', async () => {
    const { svc, calls } = setup({ ...world(), recent: [] });
    expect(await svc.syncDecisions()).toBe(0);
    expect(inserts(calls).length).toBe(0);
  });
});

describe('AdaptationService.decide', () => {
  it('cambia solo status y decided_at de una propuesta (filtra por id y status propuesta)', async () => {
    const { svc, calls } = setup({ workouts: [], recent: [], recorded: new Set() });
    await svc.decide('dec-1', 'aplicada');
    const upd = calls.find((c) => c.op === 'update')!;
    expect(upd.table).toBe('adaptation_decisions');
    expect(Object.keys(upd.payload as object).sort()).toEqual(['decided_at', 'status']);
    expect((upd.payload as { status: string }).status).toBe('aplicada');
    expect(Number.isNaN(Date.parse((upd.payload as { decided_at: string }).decided_at))).toBe(false);
    expect(upd.filters).toEqual(
      expect.arrayContaining([
        ['eq', 'id', 'dec-1'],
        ['eq', 'status', 'propuesta'],
      ]),
    );
  });

  it('acepta rechazada y propaga los errores', async () => {
    const { svc } = setup({ workouts: [], recent: [], recorded: new Set() });
    await expect(svc.decide('d', 'rechazada')).resolves.toBeUndefined();
    TestBed.resetTestingModule();
    const bad = setup({
      workouts: [],
      recent: [],
      recorded: new Set(),
      updateReply: () => ({ data: null, error: { code: '42501', message: 'denegado' } }),
    });
    await expect(bad.svc.decide('d', 'aplicada')).rejects.toMatchObject({ code: '42501' });
  });
});

describe('AdaptationService.planFor', () => {
  // Rutina creada hace 30 días = semana 5 del plan; un entrenamiento en la semana 1 (hay historial).
  const base = (health: Record<string, unknown>): World => ({
    routineCreatedAt: iso(-30),
    workouts: [wk('w1', iso(-29))],
    recent: [],
    recorded: new Set(),
    health,
  });
  const HEALTH = {
    user_id: UID,
    consent_health_data: true,
    goal: 'ganar_musculo',
    last_trained: 'actualmente',
    training_styles: ['musculacion'],
    secondary_goals: [],
    has_medical_condition: false,
    pregnancy_status: 'no',
  };
  const effective = (m: Awaited<ReturnType<AdaptationService['planFor']>>) =>
    m.get(EX)!.set_plan.filter((s) => s.kind === 'efectiva').length;

  it('la duración del mesociclo sale del perfil: la semana 5 es descarga con 5 semanas y acumulación con 8', async () => {
    const intermediate = setup(base({ ...HEALTH, experience: 'intermedio' }));
    const planI = await intermediate.svc.planFor(DAY);
    TestBed.resetTestingModule();
    const beginner = setup(base({ ...HEALTH, experience: 'principiante' }));
    const planB = await beginner.svc.planFor(DAY);
    expect(effective(planB)).toBe(3); // mesociclo de 8 semanas: semana 5 sigue acumulando
    expect(effective(planI)).toBeLessThan(3); // mesociclo de 5 semanas: semana 5 toca descarga
  });

  it('solo planifica ejercicios de fuerza (omite el cardio)', async () => {
    const { svc } = setup(base({ ...HEALTH, experience: 'intermedio' }));
    const plan = await svc.planFor(DAY);
    expect([...plan.keys()]).toEqual([EX]);
  });

  it('un día que no es de la rutina activa devuelve un plan vacío', async () => {
    const { svc } = setup(base({ ...HEALTH, experience: 'intermedio' }));
    expect((await svc.planFor('00000000-0000-4000-a000-00000000dead')).size).toBe(0);
  });
});
