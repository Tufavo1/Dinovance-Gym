import type { Routes } from '@angular/router';

import {
  authGuard,
  entryGuard,
  guestGuard,
  guestModeGuard,
  guestProfiledGuard,
  onboardedGuard,
  unknownRouteGuard,
} from './core/guards';
import { GUEST_TRAINING_PROVIDERS } from './core/guest/guest-training';
import { manualLeaveGuard } from './pages/manual/manual-leave.guard';
import { recoveryGuard } from './pages/reset/recovery.guard';

export const routes: Routes = [
  {
    // Política de privacidad: pública, se abre con y sin sesión (y en modo invitado).
    path: 'privacidad',
    loadComponent: () => import('./pages/privacy/privacy.page').then((m) => m.PrivacyPage),
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'registro',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/register/register.page').then((m) => m.RegisterPage),
  },
  {
    path: 'recuperar',
    canActivate: [guestGuard],
    loadComponent: () => import('./pages/recover/recover.page').then((m) => m.RecoverPage),
  },
  {
    // Destino del enlace del correo: solo se abre con una sesión de recuperación.
    path: 'restablecer',
    canActivate: [recoveryGuard],
    loadComponent: () => import('./pages/reset/reset.page').then((m) => m.ResetPage),
  },
  {
    path: 'onboarding',
    canActivate: [authGuard],
    loadComponent: () => import('./pages/onboarding/onboarding.page').then((m) => m.OnboardingPage),
  },
  {
    // Mismo cuestionario, con las respuestas guardadas para editarlas.
    path: 'perfil',
    canActivate: [authGuard, onboardedGuard],
    data: { edit: true },
    loadComponent: () => import('./pages/onboarding/onboarding.page').then((m) => m.OnboardingPage),
  },
  {
    path: 'home',
    canActivate: [authGuard, onboardedGuard],
    data: { preload: true },
    loadComponent: () => import('./home/home.page').then((m) => m.HomePage),
  },
  {
    // Pestaña Plan: el segmento compartido (Mi rutina, Mis rutinas, Crear) vive en cada pantalla.
    path: 'plan',
    redirectTo: 'rutina',
    pathMatch: 'full',
  },
  {
    // Pestaña Tú: perfil, pareja, mensajes, datos, ciencia y cierre de sesión.
    path: 'tu',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/me/me.page').then((m) => m.MePage),
  },
  {
    path: 'rutina',
    canActivate: [authGuard, onboardedGuard],
    data: { preload: true },
    loadComponent: () => import('./pages/routine/routine.page').then((m) => m.RoutinePage),
  },
  {
    path: 'rutina/:id',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/routine/routine.page').then((m) => m.RoutinePage),
  },
  {
    // Entrenamiento guiado de un día: ejercicio por ejercicio, con peso, series, RIR y descanso.
    path: 'entrenar/:dayId',
    canActivate: [authGuard, onboardedGuard],
    data: { preload: true },
    loadComponent: () => import('./pages/workout/workout.page').then((m) => m.WorkoutPage),
  },
  {
    // Crear una rutina a mano, en 4 pasos: plan, ejercicios, series y revisión.
    path: 'crear-rutina',
    canActivate: [authGuard, onboardedGuard],
    canDeactivate: [manualLeaveGuard],
    loadComponent: () => import('./pages/manual/manual.page').then((m) => m.ManualPage),
  },
  {
    // El mismo asistente con una rutina guardada; al salir con cambios sin guardar pide confirmar.
    path: 'editar-rutina/:id',
    canActivate: [authGuard, onboardedGuard],
    canDeactivate: [manualLeaveGuard],
    loadComponent: () => import('./pages/manual/manual.page').then((m) => m.ManualPage),
  },
  {
    path: 'rutinas',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/routines/routines.page').then((m) => m.RoutinesPage),
  },
  {
    path: 'progreso',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/progress/progress.page').then((m) => m.ProgressPage),
  },
  {
    // Informe semanal y recomendaciones de carga (aceptar o rechazar).
    path: 'informe',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/report/report.page').then((m) => m.ReportPage),
  },
  {
    // Progresión por ejercicio, comparación entre semanas, mediciones y metas.
    path: 'evolucion',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/evolution/evolution.page').then((m) => m.EvolutionPage),
  },
  {
    // Vínculo opcional entre los dos perfiles: compartir rutina y comparación.
    path: 'pareja',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/partner/partner.page').then((m) => m.PartnerPage),
  },
  {
    // Datos personales, máquinas, exportar/importar e historial de modificaciones.
    path: 'mis-datos',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/data/data.page').then((m) => m.DataPage),
  },
  {
    // Mis ejercicios: los propios y los que comparte mi pareja, con la opción de crear.
    path: 'ejercicios-propios',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/own-exercises/own-exercises.page').then((m) => m.OwnExercisesPage),
  },
  {
    path: 'mensajes',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/messages/messages.page').then((m) => m.MessagesPage),
  },
  {
    path: 'ciencia',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/science/science.page').then((m) => m.SciencePage),
  },
  {
    // Rutinas que otras cuentas decidieron compartir (solo lo que su creador marcó).
    path: 'comunidad',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/community/community.page').then((m) => m.CommunityPage),
  },
  {
    // Detalle de una plantilla incluida en la app, con su compatibilidad para esta persona.
    path: 'plantilla/:id',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/template/template.page').then((m) => m.TemplatePage),
  },
  {
    path: 'glosario',
    canActivate: [authGuard, onboardedGuard],
    loadComponent: () => import('./pages/glossary/glossary.page').then((m) => m.GlossaryPage),
  },
  {
    // Modo invitado: probar la app sin cuenta, solo en memoria; es lo que se ve al abrir la app sin sesión. Las
    // pantallas de cuenta quedan fuera (authGuard redirige aquí). Los servicios de cuenta se sustituyen por fuentes en memoria solo dentro de esta rama.
    path: 'invitado',
    canActivate: [guestModeGuard],
    providers: GUEST_TRAINING_PROVIDERS,
    children: [
      {
        path: 'cuestionario',
        loadComponent: () => import('./pages/guest/guest-quiz.page').then((m) => m.GuestQuizPage),
      },
      {
        path: '',
        pathMatch: 'full',
        loadComponent: () => import('./pages/guest/guest-home.page').then((m) => m.GuestHomePage),
      },
      {
        path: 'plantilla/:id',
        data: { kind: 'plantilla' },
        loadComponent: () => import('./pages/guest/guest-routine.page').then((m) => m.GuestRoutinePage),
      },
      {
        path: 'comunidad/:id',
        data: { kind: 'comunidad' },
        loadComponent: () => import('./pages/guest/guest-routine.page').then((m) => m.GuestRoutinePage),
      },
      {
        path: 'entrenar/:dayId',
        canActivate: [guestProfiledGuard],
        loadComponent: () => import('./pages/workout/workout.page').then((m) => m.WorkoutPage),
      },
      {
        path: 'tu',
        loadComponent: () => import('./pages/guest/guest-me.page').then((m) => m.GuestMePage),
      },
      {
        path: 'glosario',
        loadComponent: () => import('./pages/glossary/glossary.page').then((m) => m.GlossaryPage),
      },
    ],
  },
  {
    // Arranque: con sesión a /home; sin sesión, directo al invitado (sin pantalla de entrada).
    path: '',
    pathMatch: 'full',
    canActivate: [entryGuard],
    children: [],
  },
  {
    path: '**',
    canActivate: [unknownRouteGuard],
    loadComponent: () => import('./pages/not-found/not-found.page').then((m) => m.NotFoundPage),
  },
];
