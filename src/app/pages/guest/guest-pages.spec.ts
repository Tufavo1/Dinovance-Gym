import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, provideRouter } from '@angular/router';

import { AuthService } from '../../core/auth.service';
import { GuestDataService, type GuestCatalog, type GuestPublication } from '../../core/guest-data.service';
import { GuestModeService } from '../../core/guest-mode.service';
import { SupabaseService } from '../../core/supabase.service';
import { SYNTHETIC_AREA_MUSCLES, SYNTHETIC_CATALOG } from '../../core/testing/synthetic-catalog';
import { ROUTINE_TEMPLATES } from '../../core/library/templates';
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
  it('una sola pantalla: lesiones y embarazo no tienen valor por defecto y hay que responderlos', async () => {
    const { guest, navigate } = await setup();
    const f = TestBed.createComponent(GuestQuizPage);
    f.detectChanges();
    const page = f.componentInstance;
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('fieldset').length).toBe(4); // nivel, lugar, lesiones y embarazo (las zonas salen solo si hay lesión)
    page.done();
    f.detectChanges();
    expect(guest.answers()).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Elige una opción.');
    // Con lesión hay que marcar al menos una zona.
    page.setInjury('si');
    page.pregnancyValue.set('no');
    page.done();
    f.detectChanges();
    expect(guest.answers()).toBeNull();
    expect(el.textContent).toContain('Marca al menos una zona.');
  });

  it('guarda las respuestas solo en memoria y vuelve a la rutina que se miraba', async () => {
    const { guest, navigate } = await setup({
      snapshot: { queryParamMap: { get: () => '/invitado/comunidad/buena' } },
    });
    const f = TestBed.createComponent(GuestQuizPage);
    f.detectChanges();
    const page = f.componentInstance;
    page.experienceValue.set('avanzado');
    page.placeValue.set('casa');
    page.setInjury('si');
    page.toggleArea('rodilla', true);
    page.toggleArea('hombro', true);
    page.toggleArea('hombro', false);
    page.pregnancyValue.set('posparto');
    page.done();
    expect(guest.answers()).toEqual({
      experience: 'avanzado',
      place: 'casa',
      injuryAreas: ['rodilla'],
      pregnancy: 'posparto',
    });
    expect(navigate).toHaveBeenCalledWith('/invitado/comunidad/buena', { replaceUrl: true });
  });

  it('sin lesiones ni embarazo: "No" explícito; nivel y lugar vienen preseleccionados', async () => {
    const { guest } = await setup();
    const f = TestBed.createComponent(GuestQuizPage);
    const page = f.componentInstance;
    expect(page.experienceValue()).toBe('principiante');
    expect(page.placeValue()).toBe('smartfit');
    page.setInjury('no');
    page.pregnancyValue.set('no');
    page.done();
    expect(guest.answers()).toEqual({
      experience: 'principiante',
      place: 'smartfit',
      injuryAreas: [],
      pregnancy: 'no',
    });
  });

  it('dice que las respuestas no salen del teléfono y enlaza a la política', async () => {
    await setup();
    const f = TestBed.createComponent(GuestQuizPage);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Tus respuestas no salen de este teléfono.');
    expect(el.querySelector('a[href="/privacidad"]')).not.toBeNull();
  });

  it('no vuelve a direcciones fuera del invitado', async () => {
    const { navigate } = await setup({ snapshot: { queryParamMap: { get: () => 'https://malo.example/x' } } });
    const f = TestBed.createComponent(GuestQuizPage);
    const page = f.componentInstance;
    page.setInjury('no');
    page.pregnancyValue.set('no');
    page.done();
    expect(navigate).toHaveBeenCalledWith('/invitado', { replaceUrl: true });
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
    expect(text).not.toMatch(/[;=≈~→×≥≤]/);
  });

  it('sin cuestionario la lista se ve de inmediato, sin veredicto y con una línea corta', async () => {
    await setup();
    const f = TestBed.createComponent(GuestHomePage);
    await settle(f);
    const el = f.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(text).toContain('Rutina buena');
    expect(text).toContain('Para empezar');
    expect(text).toContain('De la comunidad');
    expect(text).toContain('Responde 4 preguntas para saber si te conviene');
    expect(text).not.toContain('Recomendable para ti');
    expect(el.querySelectorAll('ion-button').length).toBe(0);
  });

  it('cada tarjeta trae nombre, días por semana y minutos como máximo', async () => {
    await setup();
    const f = TestBed.createComponent(GuestHomePage);
    await settle(f);
    const card = f.nativeElement.querySelector('a.card') as HTMLElement;
    expect(card.querySelectorAll('.body > span').length).toBeLessThanOrEqual(3);
    expect(f.nativeElement.textContent).toContain('1 día por semana');
  });

  it('bloques de 5 como máximo y "Ver más" para el resto', async () => {
    const many = Array.from({ length: 8 }, (_, i) => pub(`r${i}`, ['Barbell_Curl']));
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { session: signal(null), user: () => null } },
        { provide: SupabaseService, useValue: { client: {} } },
        {
          provide: GuestDataService,
          useValue: { loadCatalog: async () => CATALOG, listAllPublications: async () => many },
        },
      ],
    });
    await TestBed.inject(GuestModeService).start();
    const f = TestBed.createComponent(GuestHomePage);
    await settle(f);
    const el = f.nativeElement as HTMLElement;
    const cards = () => el.querySelectorAll('a.card').length;
    const templates = ROUTINE_TEMPLATES.length;
    expect(cards()).toBe(templates + 5);
    const more = [...el.querySelectorAll<HTMLElement>('button.more')].find((b) => b.textContent?.trim() === 'Ver más');
    more!.click();
    f.detectChanges();
    expect(cards()).toBe(templates + 8);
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
    const labels = [...(f.nativeElement as HTMLElement).querySelectorAll('ion-button, a, button')].map((b) =>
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
    const start = [...el.querySelectorAll<HTMLElement>('ion-footer ion-button')].find(
      (b) => b.textContent?.trim() === 'Empezar',
    );
    start!.click();
    expect(navigate).toHaveBeenCalledWith('/invitado/entrenar/invitado-dia-1');
  });

  it('sin cuestionario se ve la rutina sin veredicto y "Empezar" pide las 4 preguntas', async () => {
    const { guest } = await setup(route('buena'));
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const f = TestBed.createComponent(GuestRoutinePage);
    await settle(f);
    const el = f.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Responde 4 preguntas para saber si te conviene');
    expect(el.textContent).not.toContain('Recomendable para ti');
    expect(guest.selected()).toBeNull();
    const start = el.querySelector<HTMLElement>('ion-footer ion-button');
    start!.click();
    expect(nav).toHaveBeenCalledWith(['/invitado/cuestionario'], { queryParams: { volver: expect.any(String) } });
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

  it('"Tú": un solo botón primario ("Crear cuenta"), "Ya tengo cuenta" secundario y los grupos debajo', async () => {
    await setup();
    const f = TestBed.createComponent(GuestMePage);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    const buttons = [...el.querySelectorAll('ion-button')];
    const filled = buttons.filter((b) => !b.getAttribute('fill'));
    expect(filled.map((b) => b.textContent?.trim())).toEqual(['Crear cuenta']);
    const have = buttons.find((b) => b.textContent?.trim() === 'Ya tengo cuenta');
    expect(have?.getAttribute('fill')).toBe('outline');
    expect(el.querySelector('section')?.contains(have ?? null)).toBe(true);
    const text = el.textContent ?? '';
    expect(text.indexOf('Crear cuenta')).toBeLessThan(text.indexOf('Apariencia'));
    for (const t of ['Cómo funciona', 'Apariencia', 'Versión de la app']) expect(text).toContain(t);
    expect(text).not.toContain('Mis respuestas');
  });

  it('"Tú" del invitado enlaza a la política de privacidad', async () => {
    await setup();
    const f = TestBed.createComponent(GuestMePage);
    await settle(f);
    expect((f.nativeElement as HTMLElement).querySelector('a[href="/privacidad"]')).not.toBeNull();
  });

  it('"Tú" ofrece "Mis respuestas" solo si ya respondió el cuestionario', async () => {
    const { guest } = await setup();
    guest.setAnswers({ experience: 'principiante', place: 'casa', injuryAreas: [], pregnancy: 'no' });
    const f = TestBed.createComponent(GuestMePage);
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).textContent).toContain('Mis respuestas');
  });

  it('"Tú" no trae pantallas de cuenta', async () => {
    await setup();
    const f = TestBed.createComponent(GuestMePage);
    f.detectChanges();
    const text = (f.nativeElement as HTMLElement).textContent ?? '';
    for (const t of ['Mi perfil', 'Mi pareja', 'Mis datos', 'Mensajes', 'Mis ejercicios', 'Cerrar sesión']) {
      expect(text).not.toContain(t);
    }
  });
});
