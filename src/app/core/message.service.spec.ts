import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from './auth.service';
import { MessageService } from './message.service';
import type { Exercise } from './models';
import { ProfileService } from './profile.service';
import { RoutineService } from './routine.service';
import { StatsService, type Stats } from './stats.service';

const UID = '00000000-0000-4000-a000-0000000000a9';

function stats(over: Partial<Stats> = {}): Stats {
  return {
    total: 10,
    last30: 8,
    streakWeeks: 1,
    daysSinceLast: 1,
    minutesTotal: 600,
    avgRpe: 7,
    weeks: [{ start: new Date(), sessions: 0, tonnage: 0, load: 0 }],
    muscleSets: new Map(),
    strength: [],
    weights: [],
    weightAvailable: false,
    recentAvgRir: 2,
    recentAvgRpe: 7,
    ...over,
  };
}

const env = (process as unknown as { env: Record<string, string | undefined> }).env;

describe('MessageService', () => {
  const user = signal<{ id: string } | null>({ id: UID });
  let statsLoad: ReturnType<typeof vi.fn>;
  let loadActive: ReturnType<typeof vi.fn>;
  let weightKg: string | null;
  const realTz = env['TZ'];

  const svc = () => TestBed.inject(MessageService);
  const ids = () =>
    svc()
      .messages()
      .map((m) => m.id);

  beforeEach(() => {
    localStorage.clear();
    user.set({ id: UID });
    weightKg = null;
    statsLoad = vi.fn(async () => stats());
    loadActive = vi.fn(async () => ({ routine: null }));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        {
          provide: ProfileService,
          useValue: {
            load: async () => undefined,
            health: () => null,
            profile: () => (weightKg ? { weight_kg: weightKg, birth_date: null, gender: null } : null),
            injuries: () => [],
          },
        },
        { provide: RoutineService, useValue: { loadActive } },
        { provide: StatsService, useValue: { load: statsLoad } },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    if (realTz === undefined) delete env['TZ'];
    else env['TZ'] = realTz;
  });

  it('sin sesión no calcula nada', async () => {
    user.set(null);
    await svc().refresh();
    expect(statsLoad).not.toHaveBeenCalled();
    expect(svc().messages()).toEqual([]);
  });

  it('recalcula como máximo una vez cada 5 minutos, salvo que se fuerce', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
    await svc().refresh();
    await svc().refresh();
    expect(statsLoad).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2026-12-21T12:05:01Z'));
    await svc().refresh();
    expect(statsLoad).toHaveBeenCalledTimes(2);
    await svc().refresh(true);
    expect(statsLoad).toHaveBeenCalledTimes(3);
  });

  it('si las estadísticas fallan, solo queda el mensaje de bienvenida', async () => {
    statsLoad.mockRejectedValue(new Error('sin red'));
    await svc().refresh();
    expect(ids()).toEqual(['welcome']);
  });

  it('primer entrenamiento cuando no hay ninguno', async () => {
    statsLoad.mockResolvedValue(stats({ total: 0, daysSinceLast: null }));
    await svc().refresh();
    expect(ids()).toContain('first-workout');
  });

  it('inactividad desde 5 días y no antes', async () => {
    statsLoad.mockResolvedValue(stats({ daysSinceLast: 5 }));
    await svc().refresh();
    expect(ids().some((i) => i.startsWith('inactive-'))).toBe(true);
    statsLoad.mockResolvedValue(stats({ daysSinceLast: 4 }));
    await svc().refresh(true);
    expect(ids().some((i) => i.startsWith('inactive-'))).toBe(false);
  });

  it('semana cumplida al alcanzar los días de la rutina', async () => {
    loadActive.mockResolvedValue({ routine: { created_at: new Date().toISOString(), days_per_week: 3 } });
    statsLoad.mockResolvedValue(stats({ weeks: [{ start: new Date(), sessions: 3, tonnage: 0, load: 0 }] }));
    await svc().refresh();
    expect(ids().some((i) => i.startsWith('week-done-'))).toBe(true);
  });

  it('descarga por semanas seguidas o por fatiga', async () => {
    statsLoad.mockResolvedValue(stats({ streakWeeks: 5 }));
    await svc().refresh();
    expect(ids().some((i) => i.startsWith('deload-'))).toBe(true);
    statsLoad.mockResolvedValue(stats({ recentAvgRir: 0, recentAvgRpe: 9.5 }));
    await svc().refresh(true);
    expect(ids().some((i) => i.startsWith('deload-'))).toBe(true);
    statsLoad.mockResolvedValue(stats());
    await svc().refresh(true);
    expect(ids().some((i) => i.startsWith('deload-'))).toBe(false);
  });

  it('récord de fuerza con tres puntos y alza de 2,5 % o más', async () => {
    const exercise = { id: 'Barbell_Curl', name: 'Barbell Curl' } as Exercise;
    statsLoad.mockResolvedValue(
      stats({ strength: [{ exercise, first: 40, last: 45, best: 45, points: [40, 42, 45] }] }),
    );
    await svc().refresh();
    expect(ids()).toContain('pr-Barbell_Curl-45');
  });

  it('pide registrar el peso si el último tiene más de 14 días', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
    statsLoad.mockResolvedValue(
      stats({ weightAvailable: true, weights: [{ measured_on: '2026-11-20', weight_kg: 70 }] }),
    );
    await svc().refresh();
    expect(ids().some((i) => i.startsWith('weigh-'))).toBe(true);
  });

  it('rutina antigua: sugiere renovarla', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));
    loadActive.mockResolvedValue({ routine: { created_at: '2026-01-05T00:00:00Z', days_per_week: 3 } });
    await svc().refresh();
    expect(ids().some((i) => i.startsWith('renew-'))).toBe(true);
  });

  it('proteína según el peso del perfil', async () => {
    weightKg = '70';
    await svc().refresh();
    const m = svc()
      .messages()
      .find((x) => x.id === 'protein');
    expect(m?.title).toBe('Proteína: 112 a 154 g al día');
  });

  it('marcar como leído persiste por persona, baja el contador y reset lo limpia', async () => {
    await svc().refresh();
    const total = svc().messages().length;
    expect(svc().unread()).toBe(total);
    svc().markAllRead();
    expect(svc().unread()).toBe(0);
    expect(svc().isRead('welcome')).toBe(true);
    expect(JSON.parse(localStorage.getItem(`avanza.messages.read.${UID}`) ?? '[]')).toContain('welcome');
    svc().reset();
    expect(svc().messages()).toEqual([]);
    expect(svc().isRead('welcome')).toBe(false);
  });

  describe('ERR-007 la clave de la semana usa la fecha LOCAL, no UTC', () => {
    it.each([
      ['Europe/Madrid', '2026-12-20T23:30:00Z', '2026-12-21'],
      ['Pacific/Auckland', '2026-12-20T20:00:00Z', '2026-12-21'],
      ['America/Santiago', '2026-12-22T01:00:00Z', '2026-12-21'],
    ])('en %s el lunes es %s', async (tz, now, monday) => {
      env['TZ'] = tz;
      vi.useFakeTimers();
      vi.setSystemTime(new Date(now));
      statsLoad.mockResolvedValue(stats({ daysSinceLast: 6 }));
      await svc().refresh();
      expect(ids()).toContain(`inactive-${monday}`);
    });
  });
});
