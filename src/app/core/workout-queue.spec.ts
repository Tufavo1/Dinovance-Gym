import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from './auth.service';
import { SupabaseService } from './supabase.service';
import { QUEUE_VERSION, WorkoutNotStoredError, WorkoutService, type SessionPayload } from './workout.service';

const UID = '00000000-0000-4000-a000-0000000000a9';
const KEY = `avanza.pending-workouts.${UID}`;

function payload(id: number, extra: Partial<SessionPayload> = {}): SessionPayload {
  return {
    routine_day_id: '00000000-0000-4000-a000-0000000000d1',
    started_at: '2026-11-16T10:00:00.000Z',
    finished_at: '2026-11-16T11:00:00.000Z',
    session_rpe: 7,
    guide_rating: null,
    notes: 'nota sintetica',
    inol: null,
    client_id: `11111111-1111-4111-8111-${String(id).padStart(12, '0')}`,
    sets: [{ exercise_id: 'Leg_Press', set_number: 1, reps: 10, weight_kg: 80, rir: 2 }],
    ...extra,
  };
}

type Reply = { error: { code: string; message: string } | null; status: number };
const OK: Reply = { error: null, status: 200 };
const reply = (status: number, code = ''): Reply => ({ error: { code, message: 'x' }, status });

describe('Cola de entrenamientos: versión, contadores, descarte y vaciado automático', () => {
  let rpc: ReturnType<typeof vi.fn>;
  let replies: Reply[];
  const user = signal<{ id: string } | null>({ id: UID });

  const stored = () => JSON.parse(localStorage.getItem(KEY) ?? '[]') as SessionPayload[];

  beforeEach(() => {
    localStorage.clear();
    user.set({ id: UID });
    replies = [];
    rpc = vi.fn(async () => replies.shift() ?? OK);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client: { rpc } } },
        { provide: AuthService, useValue: { user } },
      ],
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('encola con la versión del formato y manda al servidor sin los campos solo locales', async () => {
    const svc = TestBed.inject(WorkoutService);
    replies = [reply(0)];
    expect(await svc.saveSession(payload(1, { day_name: 'Pierna' }))).toBe('pending');
    expect(stored()[0]).toMatchObject({ v: QUEUE_VERSION, day_name: 'Pierna' });
    expect(svc.pendingCount()).toBe(1);

    await svc.flushPending();
    const sent = (rpc.mock.calls.at(-1)?.[1] as { p_workout: Record<string, unknown> }).p_workout;
    expect(sent).not.toHaveProperty('v');
    expect(sent).not.toHaveProperty('day_name');
    expect(svc.pendingCount()).toBe(0);
  });

  it.each([
    [401, 'session_expired'],
    [0, 'offline'],
    [503, 'server'],
  ])('al encolar con estado %i, lastQueuedReason es %s y se limpia al vaciar la cola', async (status, reason) => {
    const svc = TestBed.inject(WorkoutService);
    replies = [reply(status)];
    await svc.saveSession(payload(1));
    expect(svc.lastQueuedReason()).toBe(reason);
    await svc.flushPending();
    expect(svc.lastQueuedReason()).toBeNull();
  });

  it('si no cabe en el teléfono (cuota llena), el error llega a quien guarda: no se pierde en silencio', async () => {
    const svc = TestBed.inject(WorkoutService);
    replies = [reply(0)];
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('cuota', 'QuotaExceededError');
    });
    await expect(svc.saveSession(payload(1))).rejects.toBeInstanceOf(WorkoutNotStoredError);
    expect(svc.pendingCount()).toBe(0);
    expect(svc.lastQueuedReason()).toBeNull();
    setItem.mockRestore();
    // Con espacio de nuevo, el mismo entrenamiento se encola normalmente.
    replies = [reply(0)];
    expect(await svc.saveSession(payload(1))).toBe('pending');
    expect(svc.pendingCount()).toBe(1);
  });

  it('una entrada de versión desconocida no se envía ni se descarta: se conserva y se reporta', async () => {
    localStorage.setItem(KEY, JSON.stringify([{ ...payload(1), v: 99 }, { ...payload(2), v: 1 }, payload(3)]));
    const svc = TestBed.inject(WorkoutService);
    const result = await svc.flushPending();
    expect(result).toMatchObject({ sent: 2, unsupported: 1, pending: 1 });
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(stored()).toHaveLength(1);
    expect(stored()[0].v).toBe(99);
    expect(svc.pendingCount()).toBe(1);
  });

  it('discardPending vacía solo la cola de la persona con sesión y devuelve cuántos había', () => {
    localStorage.setItem(KEY, JSON.stringify([payload(1), payload(2)]));
    localStorage.setItem('avanza.pending-workouts.otra', JSON.stringify([payload(3)]));
    const svc = TestBed.inject(WorkoutService);
    expect(svc.pendingCount()).toBe(2);
    expect(svc.discardPending()).toBe(2);
    expect(svc.pendingCount()).toBe(0);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(localStorage.getItem('avanza.pending-workouts.otra')).not.toBeNull();
  });

  describe('vaciado automático', () => {
    const settle = async () => {
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    };

    it('al volver la red envía lo pendiente; varios eventos seguidos no lanzan vaciados en paralelo', async () => {
      localStorage.setItem(KEY, JSON.stringify([payload(1)]));
      let release!: (r: Reply) => void;
      rpc.mockImplementationOnce(() => new Promise<Reply>((r) => (release = r)));
      const svc = TestBed.inject(WorkoutService);

      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
      await settle();
      expect(rpc).toHaveBeenCalledTimes(1);
      release(OK);
      await settle();
      expect(svc.pendingCount()).toBe(0);
    });

    it('al volver a primer plano (visibilitychange) vacía; sin pendientes no hace nada', async () => {
      const svc = TestBed.inject(WorkoutService);
      document.dispatchEvent(new Event('visibilitychange'));
      await settle();
      expect(rpc).not.toHaveBeenCalled();

      localStorage.setItem(KEY, JSON.stringify([payload(1)]));
      svc.discardPending(); // fuerza refresco de la señal
      localStorage.setItem(KEY, JSON.stringify([payload(2)]));
      window.dispatchEvent(new Event('online'));
      await settle();
      expect(rpc).toHaveBeenCalledTimes(1);
    });
  });

  describe('retiro del consentimiento: pendientes sin datos de salud', () => {
    it('vacía zonas, nota y puntaje de molestia de los pendientes del usuario actual y conserva el resto', async () => {
      const svc = TestBed.inject(WorkoutService);
      replies = [reply(0), reply(0)];
      const withPain = (n: number) =>
        payload(n, { discomfort_areas: ['rodilla', 'hombro'], discomfort_note: 'me duele', discomfort_score: 6 });
      await svc.saveSession(withPain(1));
      await svc.saveSession(withPain(2));
      const other = `avanza.pending-workouts.otra-persona`;
      localStorage.setItem(other, JSON.stringify([withPain(3)]));

      expect(svc.clearHealthDataFromPending()).toBe(2);

      for (const p of stored()) {
        expect(p.discomfort_areas).toEqual([]);
        expect(p.discomfort_note).toBeNull();
        expect(p.discomfort_score).toBeNull();
        expect(p.sets).toHaveLength(1);
        expect(p.client_id).toBeTruthy();
      }
      expect(svc.pendingCount()).toBe(2);
      expect(JSON.parse(localStorage.getItem(other)!)[0].discomfort_areas).toEqual(['rodilla', 'hombro']);
    });

    it('lo que se envía después ya no lleva datos de salud', async () => {
      const svc = TestBed.inject(WorkoutService);
      replies = [reply(0)];
      await svc.saveSession(payload(1, { discomfort_areas: ['rodilla'], discomfort_note: 'x' }));
      svc.clearHealthDataFromPending();
      await svc.flushPending();
      const sent = (rpc.mock.calls.at(-1)?.[1] as { p_workout: Record<string, unknown> }).p_workout;
      expect(sent['discomfort_areas']).toEqual([]);
      expect(sent['discomfort_note']).toBeNull();
    });

    it('sin sesión o sin pendientes no hace nada y devuelve 0', () => {
      const svc = TestBed.inject(WorkoutService);
      expect(svc.clearHealthDataFromPending()).toBe(0);
      user.set(null);
      expect(svc.clearHealthDataFromPending()).toBe(0);
    });
  });
});
