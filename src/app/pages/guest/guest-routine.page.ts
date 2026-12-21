import { Component, computed, inject, signal, type OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonFooter } from '@ionic/angular/ion-footer';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';

import { GuestModeService } from '../../core/guest-mode.service';
import type { GuestCatalog } from '../../core/guest-data.service';
import {
  GUEST_ANSWERS_DEFAULT,
  buildGuestRoutine,
  evaluateGuestSource,
  type GuestBuild,
  type GuestSource,
} from '../../core/guest/guest-profile';
import type { CompatibilityResult } from '../../core/library/compatibility';
import { templateById } from '../../core/library/templates';
import { exerciseName } from '../../core/routine/exercise-names';
import { CompatSummaryComponent } from '../../shared/compat-summary.component';
import { PlainPipe } from '../../shared/plain-symbols';
import { plural } from '../../shared/plural';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { TabBarComponent } from '../../shared/tab-bar.component';

/**
 * Detalle de una plantilla o de una rutina de la comunidad para el invitado: su evaluación con el perfil temporal, lo
 * que quedó fuera por seguridad y un botón "Entrenar" por día. No se puede copiar ni guardar.
 */
@Component({
  selector: 'app-guest-routine',
  imports: [
    PlainPipe,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonFooter,
    IonButtons,
    IonBackButton,
    IonButton,
    CompatSummaryComponent,
    SkeletonComponent,
    StateMessageComponent,
    TabBarComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"
          ><ion-back-button defaultHref="/invitado" text="Rutinas"></ion-back-button
        ></ion-buttons>
        <ion-title>{{ build()?.routine?.name ?? 'Rutina' }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        @if (loading()) {
          <app-skeleton [rows]="3" label="Preparando la rutina"></app-skeleton>
        } @else if (error()) {
          <app-state-message
            kind="error"
            title="No pudimos cargar"
            text="Revisa tu internet."
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else if (!build()) {
          <app-state-message title="No encontramos esa rutina" text="Vuelve y elige otra."></app-state-message>
        } @else {
          @if (description(); as d) {
            <p class="desc">{{ d | plain }}</p>
          }
          @if (result(); as r) {
            <app-compat-summary [result]="r" [catalog]="catalogById()"></app-compat-summary>
          } @else {
            <p class="hint">Responde 4 preguntas para saber si te conviene.</p>
          }
          @if (profiled() && build()!.omitted.length) {
            <p class="hint" role="status">
              Dejamos fuera {{ build()!.omitted.length }}
              {{ plural(build()!.omitted.length, 'ejercicio', 'ejercicios') }} por tu seguridad.
            </p>
          }
          @if (profiled() && build()!.unknown.length) {
            <p class="hint" role="status">
              {{ build()!.unknown.length }}
              {{
                plural(
                  build()!.unknown.length,
                  'ejercicio no está disponible y se omitió.',
                  'ejercicios no están disponibles y se omitieron.'
                )
              }}
            </p>
          }
          @for (d of build()!.routine.routine_days; track d.id; let first = $first) {
            <section class="day" [attr.aria-label]="d.name">
              <h2>{{ d.name | plain }}</h2>
              <ol>
                @for (e of d.routine_exercises; track e.id) {
                  <li>
                    <strong>{{ nameOf(e.exercise_id) }}</strong>
                    <span class="presc">{{ e.sets }} series de {{ e.reps_min }} a {{ e.reps_max }}</span>
                  </li>
                }
              </ol>
              @if (!first && profiled()) {
                <ion-button expand="block" fill="outline" (click)="train(d.id)" [attr.aria-label]="'Entrenar ' + d.name"
                  >Entrenar este día</ion-button
                >
              }
            </section>
          }
        }
      </div>
    </ion-content>
    @if (build()) {
      <ion-footer class="ion-no-border">
        <div class="bar">
          <ion-button expand="block" size="large" (click)="start()" [attr.aria-label]="startLabel()"
            >Empezar</ion-button
          >
        </div>
      </ion-footer>
    }
    <app-tab-bar active="rutinas"></app-tab-bar>
  `,
  styles: `
    .desc {
      margin: 0 0 var(--pz-space-3);
      overflow-wrap: anywhere;
    }
    .day {
      margin: 0 0 var(--pz-space-4);
      padding: var(--pz-space-4);
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      background: var(--pz-surface);
      box-shadow: var(--pz-shadow);
    }
    .day h2 {
      margin: 0 0 var(--pz-space-2);
      padding: 0;
      overflow-wrap: anywhere;
    }
    ol {
      margin: 0 0 var(--pz-space-3);
      padding-left: 1.4em;
    }
    li {
      margin-bottom: var(--pz-space-2);
      overflow-wrap: anywhere;
    }
    .presc {
      display: block;
      color: var(--pz-text-2);
      font-size: var(--pz-text-sm);
    }
    ion-button {
      min-height: var(--pz-target);
    }
    .bar {
      max-width: 640px;
      margin: 0 auto;
      padding: var(--pz-space-2) var(--pz-space-4);
      background: var(--pz-bg);
    }
  `,
})
export class GuestRoutinePage implements OnInit {
  protected readonly plural = plural;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly guest = inject(GuestModeService);

  readonly loading = signal(true);
  readonly error = signal(false);
  readonly build = signal<GuestBuild | null>(null);
  readonly result = signal<CompatibilityResult | null>(null);
  readonly description = signal('');
  /** Ya respondió el cuestionario: hay veredicto y se puede entrenar. */
  readonly profiled = computed(() => this.guest.profiled());
  readonly startLabel = computed(() => {
    const first = this.build()?.routine.routine_days[0];
    return first ? `Empezar ${first.name}` : 'Empezar';
  });
  private readonly catalog = signal<GuestCatalog | null>(null);
  readonly catalogById = computed(() => new Map((this.catalog()?.exercises ?? []).map((e) => [e.id, e])));

  private loadedWith: unknown = undefined;

  ngOnInit() {
    void this.load();
  }

  /** Al volver del cuestionario la página puede reutilizarse: si cambiaron las respuestas, se evalúa de nuevo. */
  ionViewWillEnter() {
    if (!this.loading() && this.guest.answers() !== this.loadedWith) void this.load();
  }

  async load() {
    this.error.set(false);
    this.loading.set(true);
    try {
      const answers = this.guest.answers();
      this.loadedWith = answers;
      const id = this.route.snapshot.paramMap.get('id') ?? '';
      const kind = this.route.snapshot.data['kind'] as GuestSource['kind'];
      const catalog = await this.guest.ensureCatalog();
      this.catalog.set(catalog);
      let source: GuestSource | null = null;
      if (kind === 'plantilla') {
        const template = templateById(id);
        source = template ? { kind, template } : null;
      } else {
        const publication = (await this.guest.ensurePublications()).find((p) => p.id === id);
        source = publication ? { kind, publication } : null;
      }
      if (!source) {
        this.build.set(null);
        return;
      }
      this.description.set(source.kind === 'comunidad' ? source.publication.description : '');
      if (answers) {
        this.result.set(evaluateGuestSource(source, catalog, answers));
        this.build.set(await this.guest.select(source));
      } else {
        // Sin cuestionario no hay veredicto ni se puede entrenar: solo se ve la rutina.
        this.result.set(null);
        this.build.set(buildGuestRoutine(source, catalog, GUEST_ANSWERS_DEFAULT));
      }
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  nameOf(id: string): string {
    const ex = this.catalogById().get(id);
    return ex ? exerciseName(ex) : 'Ejercicio';
  }

  /** Con cuestionario respondido entrena el primer día; si no, lo pide (una sola pantalla) y vuelve aquí. */
  start() {
    const first = this.build()?.routine.routine_days[0];
    if (!first) return;
    if (this.guest.profiled()) {
      this.train(first.id);
      return;
    }
    void this.router.navigate(['/invitado/cuestionario'], { queryParams: { volver: this.router.url.split('?')[0] } });
  }

  train(dayId: string) {
    void this.router.navigateByUrl(`/invitado/entrenar/${dayId}`);
  }
}
