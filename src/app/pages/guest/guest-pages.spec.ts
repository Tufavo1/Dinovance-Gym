import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { GuestDataService, type GuestCatalog, type GuestPublication } from '../../core/guest-data.service';
import { GuestModeService } from '../../core/guest-mode.service';
import { SupabaseService } from '../../core/supabase.service';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from '../../core/testing/synthetic-catalog';
import { TabBarComponent } from '../../shared/tab-bar.component';
import { GuestHomePage } from './guest-home.page';
import { GuestMePage } from './guest-me.page';
import { GuestQuizPage } from './guest-quiz.page';
import { GuestRoutinePage } from './guest-routine.page';

const CATALOG: GuestCatalog = {
  exercises: SYNTHETIC_CATALOG,
  areaMuscles: SYNTHETIC_AREA_MUSCLES,
  contraindications: [],
};
const pub = (id: string, ids: string[]): GuestPublication => ({
  id,
  name: `Rutina ${id}`,
  description: 'Para empezar',
  require_effort: false,
  published_at: 'x',
  payload: {
    goal: 'salud_general',
    days_per_week: 1,
    place: null,
    days: [
      {
        day_index: 1,
        name: 'Día A',
        exercises: ids.map((exercise_id) => ({ exercise_id, sets: 3, reps_min: 8, reps_max: 12, rest_seconds: 60 })),
      },
    ],
  },
});
const PUBS = [pub('buena', ['Barbell_Curl', 'Hammer_Curls']), pub('mala', ['Leg_Extensions'])];

async function setup(route: unknown = {}) {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: { session: signal(null), user: () => null } },
      { provide: SupabaseService, useValue: { client: {} } },
      {
        provide: GuestDataService,
        useValue: { loadCatalog: async () => CATALOG, listAllPublications: async () => PUBS },
      },
      { provide: ActivatedRoute, useValue: route },
    ],
  });
  const guest = TestBed.inject(GuestModeService);
  const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  await guest.start();
  return { guest, navigate };
}

const settle = async (f: { detectChanges(): void }) => {
  f.detectChanges();
  await new Promise((r) => setTimeout(r, 0));
  f.detectChanges();
};

describe('cuestionario temporal del invitado', () => {
  it('tres pasos: nivel, lugar y salud; guarda las respuestas solo en memoria', async () => {
    const { guest, navigate } = await setup();
    const f = TestBed.createComponent(GuestQuizPage);
    f.detectChanges();
    const page = f.componentInstance;
    expect(page.step()).toBe(1);
    page.patch({ experience: 'avanzado' });
    page.next();
    page.patch({ place: 'casa' });
    page.next();
    expect(page.step()).toBe(3);
    page.toggleArea('rodilla', true);
    page.toggleArea('hombro', true);
    page.toggleArea('hombro', false);
    page.patch({ pregnancy: 'posparto' });
    page.next();
    expect(guest.answers()).toEqual({
      experience: 'avanzado',
      place: 'casa',
      injuryAreas: ['rodilla'],
      pregnancy: 'posparto',
    });
    expect(navigate).toHaveBeenCalledWith('/invitado', { replaceUrl: true });
  });

  it('salir cancela el modo invitado', async () => {
    const { guest, navigate } = await setup();
    const f = TestBed.createComponent(GuestQuizPage);
    f.componentInstance.cancel();
    expect(guest.active()).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/login', { replaceUrl: true });
  });

  it('textos sin símbolos prohibidos', async () => {
    await setup();
    const f = TestBed.createComponent(GuestQuizPage);
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).not.toMatch(/[;=≈~→×≥≤]/);
  });
});

describe('inicio del invitado: evaluación para el perfil temporal', () => {
  it('lista plantillas y comunidad con su veredicto y el motivo', async () => {
    const { guest } = await setup();
    guest.setAnswers({ experience: 'intermedio', place: 'otro_gimnasio', injuryAreas: ['rodilla'], pregnancy: 'no' });
    const f = TestBed.createComponent(GuestHomePage);
    await settle(f);
    const text = (f.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Rutina buena');
    expect(text).toContain('Recomendable para ti');
    expect(text).toContain('Rutina mala');
    expect(text).toContain('No recomendable para ti');
    expect(text).toContain('Crear cuenta para guardar tu progreso');
    expect(text).not.toMatch(/[;=≈~→×≥≤]/);
  });

  it('muestra el aviso "Necesitas una cuenta" una sola vez', async () => {
    const { guest } = await setup();
    guest.setAnswers({ experience: 'principiante', place: 'casa', injuryAreas: [], pregnancy: 'no' });
    guest.notice.set('Necesitas una cuenta');
    const f = TestBed.createComponent(GuestHomePage);
    await settle(f);
    expect((f.nativeElement as HTMLElement).textContent).toContain('Necesitas una cuenta');
    f.destroy();
    expect(guest.notice()).toBeNull();
  });

  it('el invitado no puede copiar ni publicar: no hay esos botones', async () => {
    const { guest } = await setup();
    guest.setAnswers({ experience: 'principiante', place: 'casa', injuryAreas: [], pregnancy: 'no' });
    const f = TestBed.createComponent(GuestHomePage);
    await settle(f);
    const labels = [...(f.nativeElement as HTMLElement).querySelectorAll('ion-button')].map((b) =>
      b.textContent?.trim(),
    );
    expect(labels.some((l) => /copiar|publicar|compartir/i.test(l ?? ''))).toBe(false);
  });
});

describe('detalle de una rutina de la comunidad', () => {
  const route = (id: string) => ({ snapshot: { paramMap: { get: () => id }, data: { kind: 'comunidad' } } });

  it('deja fuera lo contraindicado, lo avisa y ofrece entrenar el día', async () => {
    const { guest, navigate } = await setup(route('buena'));
    guest.setAnswers({ experience: 'intermedio', place: 'otro_gimnasio', injuryAreas: ['rodilla'], pregnancy: 'no' });
    const f = TestBed.createComponent(GuestRoutinePage);
    await settle(f);
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Recomendable para ti');
    const train = [...el.querySelectorAll<HTMLElement>('ion-button')].find((b) => b.textContent?.trim() === 'Entrenar');
    train!.click();
    expect(navigate).toHaveBeenCalledWith('/invitado/entrenar/invitado-dia-1');
  });

  it('con una rodilla lesionada la rutina de piernas no es recomendable y el aviso de seguridad se ve', async () => {
    const { guest } = await setup(route('mala'));
    guest.setAnswers({ experience: 'intermedio', place: 'otro_gimnasio', injuryAreas: ['rodilla'], pregnancy: 'no' });
    const f = TestBed.createComponent(GuestRoutinePage);
    await settle(f);
    const text = (f.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('No recomendable para ti');
    expect(text).toContain('rodilla');
    expect(guest.selected()?.omitted).toEqual(['Leg_Extensions']);
  });

  it('avisa cuando un ejercicio no está en el catálogo de invitado', async () => {
    const withUnknown = pub('rara', ['propio-1', 'Barbell_Curl']);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { session: signal(null), user: () => null } },
        { provide: SupabaseService, useValue: { client: {} } },
        {
          provide: GuestDataService,
          useValue: { loadCatalog: async () => CATALOG, listAllPublications: async () => [withUnknown] },
        },
        { provide: ActivatedRoute, useValue: route('rara') },
      ],
    });
    const guest = TestBed.inject(GuestModeService);
    await guest.start();
    guest.setAnswers({ experience: 'intermedio', place: 'otro_gimnasio', injuryAreas: [], pregnancy: 'no' });
    const f = TestBed.createComponent(GuestRoutinePage);
    await settle(f);
    expect((f.nativeElement as HTMLElement).textContent).toContain('no está disponible y se omitió');
  });
});

describe('barra de pestañas y "Tú" del invitado', () => {
  it('el invitado solo ve Rutinas y Tú', async () => {
    await setup();
    const f = TestBed.createComponent(TabBarComponent);
    f.componentRef.setInput('active', 'rutinas');
    f.detectChanges();
    const labels = [...(f.nativeElement as HTMLElement).querySelectorAll('a')].map((a) => a.getAttribute('aria-label'));
    expect(labels).toEqual(['Rutinas', 'Tú']);
  });

  it('un registrado ve las cuatro de siempre', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const f = TestBed.createComponent(TabBarComponent);
    f.componentRef.setInput('active', 'home');
    f.detectChanges();
    const labels = [...(f.nativeElement as HTMLElement).querySelectorAll('a')].map((a) => a.getAttribute('aria-label'));
    expect(labels).toEqual(['Hoy', 'Plan', 'Progreso', 'Tú']);
  });

  it('"Tú" solo trae cómo funciona, apariencia, versión y crear cuenta', async () => {
    await setup();
    const f = TestBed.createComponent(GuestMePage);
    f.detectChanges();
    const text = (f.nativeElement as HTMLElement).textContent ?? '';
    for (const t of ['Cómo funciona', 'Apariencia', 'Versión de la app', 'Crear cuenta para guardar tu progreso']) {
      expect(text).toContain(t);
    }
    for (const t of ['Mi perfil', 'Mi pareja', 'Mis datos', 'Mensajes', 'Mis ejercicios', 'Cerrar sesión']) {
      expect(text).not.toContain(t);
    }
  });
});
