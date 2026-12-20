import { Component, computed, inject, signal } from '@angular/core';
import { PlainPipe } from '../../shared/plain-symbols';
import { ActivatedRoute, Router } from '@angular/router';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';

import { exerciseAvailability, type ExerciseAvailability } from '../../core/catalog/availability';
import { ExerciseClearanceService } from '../../core/exercise-clearance.service';
import { ExerciseService } from '../../core/exercise.service';
import { assessCompatibility } from '../../core/library/compatibility';
import { templateById, templateToRoutine, type RoutineTemplate } from '../../core/library/templates';
import { dropsPerDay } from '../../core/library/templates/vuelta-al-primer';
import { ProfileService } from '../../core/profile.service';
import { buildAthleteProfile } from '../../core/routine/athlete-profile';
import { exerciseName } from '../../core/routine/exercise-names';
import { ageFrom } from '../../core/routine.service';
import { TrainingModeService } from '../../core/training-mode.service';
import { effortRangeLabel } from '../../core/training/effort-scale';
import { ClearanceUi } from '../../shared/clearance-ui.service';
import { compatViewerFrom } from '../../shared/compat-viewer';
import { CompatSummaryComponent } from '../../shared/compat-summary.component';
import { plural } from '../../shared/plural';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { TabBarComponent } from '../../shared/tab-bar.component';
import { TermHelpComponent } from '../../shared/term-help.component';

/**
 * Detalle de una plantilla ("Vuelta al Primer"): qué incluye, cuánto dura, si conviene a esta persona y qué ejercicios
 * tienen un aviso. "Usar esta rutina" la abre en el creador con todo precargado para revisarla y guardarla.
 */
@Component({
  selector: 'app-template-page',
  imports: [
    PlainPipe,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonButtons,
    IonBackButton,
    IonButton,
    CompatSummaryComponent,
    SkeletonComponent,
    StateMessageComponent,
    TabBarComponent,
    TermHelpComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button defaultHref="/rutinas" text="Mis rutinas"></ion-back-button
        ></ion-buttons>
        <ion-title>{{ template()?.name ?? 'Plantilla' }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        @if (loading()) {
          <app-skeleton [rows]="3" label="Preparando la plantilla"></app-skeleton>
        } @else if (!template()) {
          <app-state-message
            title="No encontramos esa plantilla"
            text="Vuelve a Mis rutinas y elige otra."
          ></app-state-message>
        } @else if (error()) {
          <app-state-message
            kind="error"
            title="No pudimos preparar la plantilla"
            [text]="error()"
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else {
          <section class="facts pz-box" aria-label="Resumen">
            <p class="nums">
              <strong>{{ template()!.days.length }} días</strong> · <strong>unos {{ minutesRange() }} min</strong> ·
              <strong>nivel exigente</strong>
            </p>
            <p class="sub">Anota el esfuerzo en cada serie.</p>
            <app-term-help term="rir" label="¿Qué es el RIR?"></app-term-help>
            <app-term-help term="dropset"></app-term-help>
          </section>

          @if (compat(); as r) {
            <app-compat-summary [result]="r" [catalog]="catalog()"></app-compat-summary>
          }

          @if (missing().length) {
            <p class="hint" role="status">
              <strong>{{ missing().length }}</strong>
              {{
                plural(
                  missing().length,
                  'ejercicio no está en el catálogo y se omitió.',
                  'ejercicios no están en el catálogo y se omitieron.'
                )
              }}
            </p>
          }

          @if (blockedCount() > 0) {
            <section class="blocked pz-box" role="alert">
              <h2>
                {{ blockedCount() }} {{ plural(blockedCount(), 'ejercicio tiene', 'ejercicios tienen') }} advertencia de
                salud
              </h2>
              <p>Márcalo si tu profesional lo autorizó. Si no, cámbialo al guardar.</p>
              <app-term-help term="autorizacion"></app-term-help>
            </section>
          }

          @for (d of routine()?.days ?? []; track d.day_index) {
            <details class="day pz-box" [open]="d.day_index === 1">
              <summary>
                <span class="d-name">Día {{ d.day_index }} · {{ d.name }}</span>
                <span class="d-meta"
                  >{{ d.exercises.length }} {{ plural(d.exercises.length, 'ejercicio', 'ejercicios') }}</span
                >
              </summary>
              <ol>
                @for (e of d.exercises; track e.exercise_id) {
                  <li>
                    <strong>{{ nameOf(e.exercise_id) }}</strong>
                    <span class="presc">
                      {{ e.sets }} series de {{ e.reps_min }} a {{ e.reps_max }} · descanso {{ clock(e.rest_seconds) }}
                      @if (e.rir_target) {
                        · {{ rirText(e.rir_target) }}
                      }
                    </span>
                    @let a = availability(e.exercise_id);
                    @if (a && a.status === 'bloqueado') {
                      @for (r of a.reasons; track r.text) {
                        <span class="reason bad"
                          ><span class="pz-sr-only">No recomendado: </span>{{ r.text | plain }}</span
                        >
                      }
                      <ion-button
                        fill="outline"
                        [attr.aria-label]="'Me lo autorizaron: ' + nameOf(e.exercise_id)"
                        (click)="authorize(e.exercise_id, a)"
                        >Me lo autorizaron</ion-button
                      >
                    }
                    @if (e.notes || (a && a.status !== 'bloqueado' && a.reasons.length)) {
                      <details class="tech">
                        <summary>
                          {{ a && a.status !== 'bloqueado' && a.reasons.length ? 'Nota y aviso' : 'Nota' }}
                        </summary>
                        @if (e.notes) {
                          <span class="note">{{ e.notes | plain }}</span>
                        }
                        @if (a && a.status !== 'bloqueado') {
                          @for (r of a.reasons; track r.text) {
                            <span class="reason"><span class="pz-sr-only">Aviso: </span>{{ r.text | plain }}</span>
                          }
                        }
                      </details>
                    }
                  </li>
                }
              </ol>
            </details>
          }

          <ion-button expand="block" class="use" (click)="use()">Usar rutina</ion-button>
        }
      </div>
    </ion-content>
    <app-tab-bar active="plan"></app-tab-bar>
  `,
  styles: `
    .facts,
    .blocked,
    .day {
      padding: var(--pz-space-4);
      margin: var(--pz-space-3) 0;
    }
    .facts .nums {
      margin: 0;
      font-size: var(--pz-text-lg);
    }
    .facts .sub {
      margin: var(--pz-space-1) 0 var(--pz-space-2);
      color: var(--pz-text-2);
    }
    .tech summary {
      min-height: var(--pz-target);
      display: flex;
      align-items: center;
      cursor: pointer;
      font-size: var(--pz-text-sm);
    }
    .blocked h2 {
      margin: 0 0 var(--pz-space-2);
      font-size: var(--pz-text-lg);
    }
    summary {
      display: flex;
      flex-direction: column;
      min-height: var(--pz-target);
      cursor: pointer;
    }
    .d-name {
      font-weight: 700;
    }
    .d-meta {
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    ol {
      margin: var(--pz-space-3) 0 0;
      padding-left: 1.4em;
    }
    li {
      margin-bottom: var(--pz-space-3);
    }
    .presc,
    .note,
    .reason {
      display: block;
      font-size: var(--pz-text-sm);
    }
    .note {
      color: var(--pz-text-2);
    }
    .reason {
      margin-top: 2px;
    }
    .reason.bad {
      color: var(--pz-danger);
      font-weight: 700;
    }
    li ion-button {
      min-height: var(--pz-target);
      margin: var(--pz-space-2) 0 0;
    }
    .use {
      min-height: var(--pz-target);
      margin-top: var(--pz-space-4);
    }
  `,
})
export class TemplatePage {
  protected readonly plural = plural;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly profiles = inject(ProfileService);
  private readonly catalogSvc = inject(ExerciseService);
  private readonly tm = inject(TrainingModeService);
  private readonly clearanceSvc = inject(ExerciseClearanceService);
  private readonly clearanceUi = inject(ClearanceUi);

  readonly template = signal<RoutineTemplate | undefined>(templateById(this.route.snapshot.paramMap.get('id') ?? ''));
  readonly loading = signal(true);
  readonly error = signal('');
  readonly clearances = signal<ReadonlySet<string>>(new Set());
  readonly catalog = computed(() => this.catalogSvc.byId());

  /** La plantilla ya convertida a rutina con el perfil de esta persona. */
  readonly built = computed(() => {
    const t = this.template();
    const h = this.profiles.health();
    if (!t || !h || this.loading()) return null;
    const pr = this.profiles.profile();
    const athlete = buildAthleteProfile(
      h,
      this.profiles.injuries(),
      ageFrom(pr?.birth_date ?? null),
      pr?.gender ?? null,
    );
    return templateToRoutine(t, this.catalog(), athlete);
  });
  readonly routine = computed(() => this.built()?.routine ?? null);
  readonly missing = computed(() => this.built()?.missing ?? []);
  readonly viewer = computed(() => {
    this.loading();
    return compatViewerFrom(this.profiles, this.tm.mode());
  });
  readonly compat = computed(() => {
    const routine = this.routine();
    const viewer = this.viewer();
    if (!routine || !viewer) return null;
    return assessCompatibility({ routine, viewer, catalogById: this.catalog() });
  });
  private readonly availMap = computed(() => {
    const out = new Map<string, ExerciseAvailability>();
    const viewer = this.viewer();
    const routine = this.routine();
    if (!viewer || !routine) return out;
    const ctx = {
      health: viewer.profile,
      injuries: viewer.injuries,
      age: viewer.age ?? null,
      gender: viewer.gender ?? null,
      gear: viewer.gear,
      areaMuscles: this.catalogSvc.areaMuscles(),
      exerciseContraindications: this.catalogSvc.contraindications(),
      clearances: this.clearances(),
    };
    for (const d of routine.days) {
      for (const e of d.exercises) {
        const ex = this.catalog().get(e.exercise_id);
        if (ex && !out.has(e.exercise_id)) out.set(e.exercise_id, exerciseAvailability(ex, ctx));
      }
    }
    return out;
  });
  readonly blockedCount = computed(() => [...this.availMap().values()].filter((a) => a.status === 'bloqueado').length);
  readonly minutesRange = computed(() => {
    const m = (this.template()?.days ?? []).map((d) => d.minutes);
    return m.length ? `${Math.min(...m)}-${Math.max(...m)}` : '';
  });
  readonly drops = computed(() => {
    const t = this.template();
    return t ? dropsPerDay(t).reduce((a, b) => a + b, 0) : 0;
  });

  constructor() {
    void this.load();
  }

  async load() {
    this.error.set('');
    this.loading.set(true);
    try {
      await Promise.all([this.profiles.load(), this.catalogSvc.ensureLoaded()]);
      this.clearances.set(await this.clearanceSvc.list().catch(() => new Set<string>()));
    } catch {
      this.error.set('Revisa tu internet e inténtalo de nuevo.');
    } finally {
      this.loading.set(false);
    }
  }

  availability(id: string): ExerciseAvailability | null {
    const a = this.availMap().get(id);
    return a && a.status !== 'disponible' ? a : null;
  }

  nameOf(id: string): string {
    const ex = this.catalog().get(id);
    return ex ? exerciseName(ex) : 'Ejercicio';
  }

  /** Con el modo básico, en palabras ("te quedan 1-2 repeticiones"); si no, en la escala que eligió la persona. */
  rirText(range: readonly [number, number]): string {
    if (this.tm.isBasic()) {
      const [lo, hi] = range;
      return `te quedan ${lo === hi ? lo : `${lo}-${hi}`} ${hi === 1 ? 'repetición' : 'repeticiones'} de sobra`;
    }
    return effortRangeLabel(this.profiles.health()?.effort_scale ?? 'rir', range);
  }

  clock(s: number): string {
    return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  async authorize(id: string, a: ExerciseAvailability) {
    const ok = await this.clearanceUi.authorize(id, this.nameOf(id), a.reasons);
    if (ok) this.clearances.set(new Set([...this.clearances(), id]));
  }

  use() {
    const t = this.template();
    if (t) void this.router.navigate(['/crear-rutina'], { queryParams: { plantilla: t.id } });
  }
}
