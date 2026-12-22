import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AlertController } from '@ionic/angular/alert-controller';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonCard } from '@ionic/angular/ion-card';
import { IonCardContent } from '@ionic/angular/ion-card-content';
import { IonCardHeader } from '@ionic/angular/ion-card-header';
import { IonCardTitle } from '@ionic/angular/ion-card-title';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonRefresher } from '@ionic/angular/ion-refresher';
import { IonRefresherContent } from '@ionic/angular/ion-refresher-content';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import type { RefresherCustomEvent, ViewWillEnter } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { alertCircleOutline, checkmark, cloudUploadOutline, play } from 'ionicons/icons';

import { ExerciseService } from '../core/exercise.service';
import { isAccessDenied } from '../core/postgrest-failure';
import { ProfileService } from '../core/profile.service';
import { ReportService } from '../core/report.service';
import { exerciseName } from '../core/routine/exercise-names';
import { RoutineService, type StoredRoutine } from '../core/routine.service';
import { WorkoutService, type WorkoutProgress } from '../core/workout.service';
import { HeaderActionsComponent } from '../shared/header-actions.component';
import { goalLabel } from '../shared/goal-label';
import { count, plural } from '../shared/plural';
import { requestErrorText } from '../shared/request-feedback';
import { SkeletonComponent } from '../shared/skeleton.component';
import { PolicyUpdateSheetComponent } from '../shared/policy-update-sheet.component';
import { StateMessageComponent } from '../shared/state-message.component';
import { TabBarComponent } from '../shared/tab-bar.component';

const WEEK_DAYS = [
  { letter: 'L', name: 'lunes' },
  { letter: 'M', name: 'martes' },
  { letter: 'M', name: 'miércoles' },
  { letter: 'J', name: 'jueves' },
  { letter: 'V', name: 'viernes' },
  { letter: 'S', name: 'sábado' },
  { letter: 'D', name: 'domingo' },
];

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  imports: [
    RouterLink,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    IonButton,
    IonButtons,
    IonIcon,
    IonRefresher,
    IonRefresherContent,
    TabBarComponent,
    HeaderActionsComponent,
    SkeletonComponent,
    StateMessageComponent,
    PolicyUpdateSheetComponent,
  ],
})
export class HomePage implements ViewWillEnter {
  private readonly policySheet = viewChild(PolicyUpdateSheetComponent);
  private readonly profiles = inject(ProfileService);
  private readonly routines = inject(RoutineService);
  private readonly workouts = inject(WorkoutService);
  private readonly alerts = inject(AlertController);
  private readonly reports = inject(ReportService);
  private readonly catalog = inject(ExerciseService);

  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly accessDenied = signal(false);
  readonly offline = signal(false);
  private readonly routine = signal<StoredRoutine | null>(null);
  private readonly progress = signal<WorkoutProgress | null>(null);
  /** Entrenamientos guardados en el teléfono que aún no llegaron a la cuenta (sin conexión). */
  readonly pendingCount = computed(() => this.workouts.pendingCount());
  /** La cola quedó parada porque la sesión expiró: hay que volver a entrar para enviarla. */
  readonly sessionExpired = computed(() => this.workouts.lastQueuedReason() === 'session_expired');
  /** Entrenamientos que la cuenta no aceptó: siguen en el teléfono hasta que la persona los descarte. */
  readonly rejectedCount = signal(0);
  readonly discarding = signal(false);
  /** Entradas de la cola guardadas por otra versión de la app (más nueva): se conservan sin enviar. */
  readonly unsupportedCount = signal(0);
  readonly unsupportedText = computed(() => {
    const n = this.unsupportedCount();
    return n === 0
      ? null
      : `Hay ${count(n, 'entrenamiento guardado', 'entrenamientos guardados')} con otra versión de la app. Actualiza la app para enviarlos.`;
  });

  constructor() {
    addIcons({ cloudUploadOutline, alertCircleOutline, checkmark, play });
  }

  readonly pendingText = computed(() => {
    const n = this.pendingCount();
    if (n === 0) return null;
    const title = `${count(n, 'entrenamiento guardado', 'entrenamientos guardados')} en el teléfono.`;
    return this.sessionExpired()
      ? { title, body: 'Inicia sesión para enviarlos.' }
      : { title, body: 'Se enviarán al haber conexión.' };
  });

  readonly rejectedText = computed(() => {
    const n = this.rejectedCount();
    if (n === 0) return null;
    return n === 1
      ? {
          title: '1 entrenamiento no se pudo guardar en tu cuenta.',
          body: 'Tenía datos que la app no pudo aceptar, así que no se volverá a enviar. Sigue en este teléfono hasta que lo descartes.',
        }
      : {
          title: `${n} entrenamientos no se pudieron guardar en tu cuenta.`,
          body: 'Tenían datos que la app no pudo aceptar, así que no se volverán a enviar. Siguen en este teléfono hasta que los descartes.',
        };
  });

  readonly firstName = computed(() => {
    const name = this.profiles.profile()?.full_name?.trim();
    return name ? name.split(/\s+/)[0] : '';
  });

  readonly today = computed(() => {
    const r = this.routine();
    if (!r || r.routine_days.length === 0) return null;
    const day = r.routine_days[this.progress()?.nextDay ?? 0] ?? r.routine_days[0];
    return {
      id: day.id,
      day_index: day.day_index,
      title: day.name.replace(/^Día \d+ · /, ''),
      exercises: day.routine_exercises.length,
      minutes: day.estimated_minutes,
      /** Los tres primeros ejercicios (nombre y series) y cuántos quedan fuera de la vista previa. */
      preview: day.routine_exercises.slice(0, 3).map((e) => {
        const ex = this.catalog.byId().get(e.exercise_id);
        return {
          id: e.id,
          name: ex ? exerciseName(ex) : 'Ejercicio no disponible',
          sets: count(e.sets, 'serie', 'series'),
        };
      }),
      more: Math.max(0, day.routine_exercises.length - 3),
    };
  });

  /**
   * La semana: el servicio solo entrega cuántos entrenamientos van (no en qué día), así que la tira
   * marca el día de hoy (con tilde si ya entrenaste hoy) y las marcas de abajo cuentan lo hecho.
   */
  readonly week = computed(() => {
    const r = this.routine();
    const p = this.progress();
    if (!r || !p) return null;
    const goal = r.routine_days.length;
    const done = p.doneThisWeek;
    const now = new Date();
    const todayIndex = (now.getDay() + 6) % 7; // lunes = 0
    const last = p.lastDoneAt ? new Date(p.lastDoneAt) : null;
    const trainedToday = !!last && last.toDateString() === now.toDateString();
    return {
      done,
      goal,
      marks: Array.from({ length: Math.max(goal, done) }, (_, i) => i < done),
      days: WEEK_DAYS.map((d, i) => ({ ...d, today: i === todayIndex, done: i === todayIndex && trainedToday })),
      label: `Esta semana: ${done} de ${goal} ${plural(goal, 'entrenamiento hecho', 'entrenamientos hechos')}`,
      message: done >= goal ? '¡Cumpliste tu semana!' : 'Toca Empezar: la app te guía ejercicio por ejercicio.',
    };
  });

  readonly greeting = () => {
    const h = new Date().getHours();
    return h < 12 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches';
  };

  readonly todayTitle = computed(() => {
    if (this.loading()) return 'Cargando…';
    const t = this.today();
    return t ? `Día ${t.day_index} · ${t.title}` : 'Tu primera rutina';
  });

  readonly todayDetail = computed(() => {
    const t = this.today();
    if (t)
      return `${t.exercises} ${plural(t.exercises, 'ejercicio', 'ejercicios')}${t.minutes ? ` · unos ${t.minutes} min` : ''}`;
    return this.loading() ? '' : 'La armamos en segundos con tus respuestas.';
  });

  /** "Objetivo: Ganar músculo · 3 días por semana", en lenguaje llano. */
  readonly summary = computed(() => {
    const h = this.profiles.health();
    if (!h) return null;
    const goal = h.goal ? goalLabel(h.goal) : null;
    const days = h.days_per_week ? `${h.days_per_week} ${plural(h.days_per_week, 'día', 'días')} por semana` : null;
    return { goal, days };
  });

  /** Se recarga cada vez que se vuelve a Inicio (por ejemplo, después de terminar un día). */
  ionViewWillEnter() {
    void this.load();
    void this.policySheet()?.check();
  }

  async refresh(ev: RefresherCustomEvent) {
    try {
      await this.load();
    } finally {
      await ev.target.complete();
    }
  }

  async load() {
    this.loading.set(true);
    this.loadError.set('');
    // Entrenamientos que quedaron sin enviar por falta de conexión.
    this.rejectedCount.set(this.workouts.rejectedWorkouts().length);
    void this.workouts
      .flushPending()
      .then((r) => this.unsupportedCount.set(r.unsupported))
      // Auxiliar: el envío pendiente se reintenta solo; la carga principal no depende de él.
      .catch(() => undefined)
      .finally(() => this.rejectedCount.set(this.workouts.rejectedWorkouts().length));
    try {
      const { routine, offline } = await this.routines.loadActive();
      this.routine.set(routine);
      this.offline.set(offline);
      // Los nombres de la vista previa salen del catálogo; si no llega, se muestra sin nombres.
      if (routine) void this.catalog.ensureLoaded().catch(() => undefined);
      this.progress.set(routine && !offline ? await this.workouts.progress(routine) : null);
      // Análisis semanal automático: cierra en segundo plano los informes de las semanas ya
      // terminadas que falten (no hay tarea programada en el servidor).
      // Auxiliar: los informes faltantes se vuelven a intentar en la próxima visita.
      if (!offline) void this.reports.ensureReports().catch(() => undefined);
      this.accessDenied.set(false);
    } catch (error) {
      this.progress.set(null);
      if (isAccessDenied(error)) {
        this.routine.set(null);
        this.offline.set(false);
        this.accessDenied.set(true);
      }
      this.loadError.set(requestErrorText(error));
    } finally {
      this.loading.set(false);
    }
  }

  /** Descartar es irreversible: se borran del teléfono los entrenamientos que la cuenta no aceptó. */
  async discardRejected() {
    const n = this.rejectedCount();
    if (n === 0 || this.discarding()) return;
    this.discarding.set(true);
    try {
      const alert = await this.alerts.create({
        header: n === 1 ? '¿Descartar este entrenamiento?' : `¿Descartar ${n} entrenamientos?`,
        message: 'Se borrarán de este teléfono y no se podrán recuperar. Tu historial en la cuenta no cambia.',
        buttons: [
          { text: 'Conservar', role: 'cancel' },
          { text: 'Descartar', role: 'destructive' },
        ],
      });
      await alert.present();
      const { role } = await alert.onDidDismiss();
      if (role !== 'destructive') return;
      this.workouts.dismissRejected();
      this.rejectedCount.set(this.workouts.rejectedWorkouts().length);
    } finally {
      this.discarding.set(false);
    }
  }
}
