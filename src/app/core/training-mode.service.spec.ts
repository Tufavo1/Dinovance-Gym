import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { AuthService } from './auth.service';
import { localStore } from './local-store';
import type { HealthProfile } from './models';
import { ProfileService } from './profile.service';
import { SupabaseService } from './supabase.service';
import { TrainingModeService } from './training-mode.service';

const UID = '00000000-0000-4000-a000-0000000000a7';
const health = (mode: 'basico' | 'avanzado'): HealthProfile => ({ user_id: UID, training_mode: mode }) as HealthProfile;

describe('TrainingModeService', () => {
  const user = signal<{ id: string } | null>({ id: UID });
  const updates: { table: string; values: Record<string, unknown>; eq: [string, string] }[] = [];
  let updateError: { message: string } | null;

  function setup() {
    const client = {
      from: (table: string) => ({
        update: (values: Record<string, unknown>) => ({
          eq: async (col: string, val: string) => {
            updates.push({ table, values, eq: [col, val] });
            return { error: updateError };
          },
        }),
      }),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client } },
        { provide: AuthService, useValue: { user } },
      ],
    });
    return { profiles: TestBed.inject(ProfileService), svc: TestBed.inject(TrainingModeService) };
  }

  beforeEach(() => {
    localStorage.clear();
    updates.length = 0;
    updateError = null;
    user.set({ id: UID });
    TestBed.resetTestingModule();
  });

  it('sin perfil ni respaldo usa avanzado (no oculta nada a quien ya existe)', () => {
    const { svc } = setup();
    expect(svc.loaded()).toBe(false);
    expect(svc.mode()).toBe('avanzado');
    expect(svc.isAdvanced()).toBe(true);
    expect(svc.showRir()).toBe(true);
  });

  it('modo básico: banderas simples y derivadas del perfil', () => {
    const { profiles, svc } = setup();
    profiles.health.set(health('basico'));
    expect(svc.loaded()).toBe(true);
    expect(svc.mode()).toBe('basico');
    expect(svc.isBasic()).toBe(true);
    expect(svc.isAdvanced()).toBe(false);
    expect(svc.showRir()).toBe(false);
    expect(svc.showRpe()).toBe(false);
    expect(svc.showOneRm()).toBe(false);
    expect(svc.showSetKinds()).toBe(false);
    expect(svc.showLoadPct()).toBe(false);
    expect(svc.showWeeklyVolume()).toBe(false);
    expect(svc.showFullReport()).toBe(false);
    expect(svc.effortInput()).toBe('simple');
    expect(svc.sessionFeel()).toBe('faces');
    expect(svc.manualAdvancedFields()).toBe(false);
    expect(svc.ownExerciseFullForm()).toBe(false);
    expect(svc.loadAdvice()).toBe('cue');
  });

  it('cambia reactivamente cuando cambia el perfil', () => {
    const { profiles, svc } = setup();
    profiles.health.set(health('basico'));
    expect(svc.mode()).toBe('basico');
    profiles.health.set(health('avanzado'));
    expect(svc.mode()).toBe('avanzado');
    expect(svc.effortInput()).toBe('rir');
    expect(svc.sessionFeel()).toBe('scale');
  });

  it('respaldo sin conexión: recuerda el último modo y solo guarda esa palabra', () => {
    const first = setup();
    first.profiles.health.set(health('basico'));
    TestBed.tick();
    expect(localStore.get(`training-mode.${UID}`)).toBe('basico');
    expect(JSON.stringify(Object.entries(localStorage))).not.toMatch(/token/i);

    // Nueva sesión de la app: el perfil aún no carga, pero el respaldo manda.
    TestBed.resetTestingModule();
    const second = setup();
    expect(second.svc.loaded()).toBe(false);
    expect(second.svc.mode()).toBe('basico');
  });

  it('un respaldo corrupto o de otra persona se ignora', () => {
    localStore.set(`training-mode.${UID}`, 'experto');
    localStore.set('training-mode.otro', 'basico');
    const { svc } = setup();
    expect(svc.mode()).toBe('avanzado');
  });

  it('setMode envía SOLO training_mode y filtra por la persona', async () => {
    const { profiles, svc } = setup();
    const before = health('avanzado');
    profiles.health.set(before);
    await svc.setMode('basico');
    expect(updates).toEqual([{ table: 'health_profiles', values: { training_mode: 'basico' }, eq: ['user_id', UID] }]);
    expect(svc.mode()).toBe('basico');
    expect(profiles.health()).toEqual({ ...before, training_mode: 'basico' });
  });

  it('si falla la base, lanza el error y el modo no cambia', async () => {
    const { profiles, svc } = setup();
    profiles.health.set(health('avanzado'));
    updateError = { message: 'fallo' };
    await expect(svc.setMode('basico')).rejects.toEqual({ message: 'fallo' });
    expect(svc.mode()).toBe('avanzado');
  });

  it('sin sesión o sin perfil no envía nada', async () => {
    const { profiles, svc } = setup();
    await expect(svc.setMode('basico')).rejects.toThrow('Sin perfil');
    profiles.health.set(health('avanzado'));
    user.set(null);
    await expect(svc.setMode('basico')).rejects.toThrow('Sin perfil');
    expect(updates).toEqual([]);
  });

  it('rechaza un modo no válido sin llamar a la base', async () => {
    const { profiles, svc } = setup();
    profiles.health.set(health('avanzado'));
    await expect(svc.setMode('experto' as never)).rejects.toThrow('Modo no válido');
    expect(updates).toEqual([]);
  });
});
