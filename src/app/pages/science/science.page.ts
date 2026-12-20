import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonIcon } from '@ionic/angular/ion-icon';
import { IonLabel } from '@ionic/angular/ion-label';
import { IonSegment } from '@ionic/angular/ion-segment';
import { IonSegmentButton } from '@ionic/angular/ion-segment-button';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { addIcons } from 'ionicons';
import { checkmarkCircle, openOutline, searchOutline } from 'ionicons/icons';

import { PubmedService, type PubmedArticle, type Verification } from '../../core/evidence/pubmed.service';
import { REFERENCES, pubmedUrl, type ReferenceSource } from '../../core/evidence/references';
import { ChoiceCardsComponent } from '../../shared/choice-cards.component';
import { ExplainComponent } from '../workout/parts/explain.component';
import { StateMessageComponent } from '../../shared/state-message.component';

/** Biblioteca de estudios en los que se basan las reglas del generador. */
@Component({
  selector: 'app-science',
  imports: [
    FormsModule,
    IonButton,
    ChoiceCardsComponent,
    ExplainComponent,
    StateMessageComponent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonContent,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonIcon,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tu" text="Tú"></ion-back-button></ion-buttons>
        <ion-title>La ciencia</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        <p class="hint">Estudios detrás de tus rutinas.</p>
        <app-explain label="¿Qué es PubMed?">
          Biblioteca médica pública. Sirve para comprobar que cada cita existe.
        </app-explain>

        <section class="live card pz-sticker" aria-labelledby="t-search">
          <h2 id="t-search">Buscar en PubMed</h2>
          <form (ngSubmit)="search()">
            <div class="pz-field">
              <label class="pz-label" for="sci-q">Tema <small>(en inglés)</small></label>
              <input
                id="sci-q"
                class="pz-input"
                type="search"
                placeholder="ej: resistance training volume hypertrophy"
                name="q"
                [(ngModel)]="q"
                aria-describedby="sci-q-help"
              />
              <p class="hint" id="sci-q-help">Se envía a PubMed. No escribas datos personales.</p>
            </div>
            <app-choice-cards
              legend="Filtros"
              [options]="filterOptions"
              [value]="activeFilters()"
              [multiple]="true"
              (choose)="setFilter($event.value, $event.checked)"
            />
            <ion-button type="submit" expand="block" [disabled]="searching()">
              <ion-icon slot="start" name="search-outline"></ion-icon>
              {{ searching() ? 'Buscando…' : 'Buscar' }}
            </ion-button>
          </form>
          @if (searchError()) {
            <app-state-message
              kind="error"
              title="No se pudo consultar PubMed"
              text="Revisa tu internet e inténtalo de nuevo."
              actionLabel="Reintentar"
              (action)="search()"
            ></app-state-message>
          }
          @for (a of results(); track a.pmid) {
            <article class="ref found">
              <h3>{{ a.title }}</h3>
              <p class="meta">
                {{ a.authors }} · {{ a.year }} · <em>{{ a.journal }}</em>
              </p>
              <a [href]="a.url" target="_blank" rel="noopener noreferrer"
                >Ver en PubMed (n.º {{ a.pmid }}) <ion-icon name="open-outline" aria-hidden="true"></ion-icon
              ></a>
            </article>
          } @empty {
            @if (searched() && !searchError()) {
              <app-state-message
                title="Sin resultados"
                text="Prueba con otras palabras o quita un filtro."
              ></app-state-message>
            }
          }
        </section>

        <h2>Estudios que respaldan las reglas</h2>
        <ion-button fill="outline" [disabled]="verifying()" (click)="verifyAll()">
          <ion-icon slot="start" name="checkmark-circle"></ion-icon>
          {{ verifying() ? 'Verificando…' : 'Verificar todos en PubMed' }}
        </ion-button>
        <ion-segment
          aria-label="Tipo de estudio"
          [value]="filter()"
          (ionChange)="filter.set($any($event.detail.value))"
        >
          <ion-segment-button value="todos"><ion-label>Todos</ion-label></ion-segment-button>
          <ion-segment-button value="JSCR" aria-label="Revista de fuerza y acondicionamiento"
            ><ion-label>Fuerza</ion-label></ion-segment-button
          >
          <ion-segment-button value="PubMed"><ion-label>PubMed</ion-label></ion-segment-button>
          <ion-segment-button value="otros"><ion-label>Otros</ion-label></ion-segment-button>
        </ion-segment>

        @for (r of list(); track r.id) {
          <details class="ref pz-sticker">
            <summary>
              <span class="r-title">{{ r.title }}</span>
              <span class="meta"
                >{{ r.year }} · <em>{{ r.journal }}</em></span
              >
            </summary>
            <p class="meta">{{ r.authors }}</p>
            <p class="take">{{ r.takeaway }}</p>
            @if (r.source === 'PubMed' || r.source === 'JSCR') {
              @if (checks()[r.id]; as v) {
                @if (v.matched) {
                  <p class="ok">
                    <ion-icon name="checkmark-circle" aria-hidden="true"></ion-icon> Verificado en PubMed ·
                    <a
                      [href]="'https://pubmed.ncbi.nlm.nih.gov/' + v.pmid + '/'"
                      target="_blank"
                      rel="noopener noreferrer"
                      >n.º {{ v.pmid }}</a
                    >
                  </p>
                } @else {
                  <p class="err">
                    No se pudo confirmar en PubMed: revisa la cita.
                    <a [href]="url(r)" target="_blank" rel="noopener noreferrer">Buscar</a>
                  </p>
                }
              } @else {
                <a [href]="url(r)" target="_blank" rel="noopener noreferrer">
                  Buscar en PubMed <ion-icon name="open-outline" aria-hidden="true"></ion-icon>
                </a>
              }
            }
          </details>
        }
      </div>
    </ion-content>
  `,
  styles: `
    .ref summary {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-height: var(--pz-target);
      justify-content: center;
      cursor: pointer;
    }
    .r-title {
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    ion-segment-button {
      min-width: 0;
    }
    ion-segment {
      margin: var(--pz-space-2) 0 var(--pz-space-4);
    }
    .ref {
      margin: 0 0 var(--pz-space-4);
      padding: var(--pz-space-3) var(--pz-space-4);
      background: var(--pz-surface);
    }
    .ref.found {
      margin: var(--pz-space-3) 0 0;
      padding: var(--pz-space-3) 0 0;
      border: 0;
      border-top: var(--pz-border-control) dashed var(--pz-line);
      border-radius: 0;
      box-shadow: none;
      background: transparent;
    }
    .ref h3 {
      font-family: var(--pz-font-text);
      font-size: var(--pz-text-md);
      margin: 0 0 var(--pz-space-1);
      overflow-wrap: anywhere;
    }
    .meta {
      font-size: var(--pz-text-sm);
      color: var(--pz-text-2);
      margin: 0 0 var(--pz-space-2);
    }
    .take {
      font-size: var(--pz-text-md);
      margin: 0 0 var(--pz-space-2);
    }
    a {
      color: var(--pz-accent-text);
      font-size: var(--pz-text-sm);
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-height: var(--pz-target);
      text-decoration: underline;
      text-underline-offset: 3px;
      overflow-wrap: anywhere;
    }
    .card {
      background: var(--pz-surface);
      padding: var(--pz-space-1) var(--pz-space-4) var(--pz-space-4);
      margin: var(--pz-space-4) 0 var(--pz-space-2);
    }
    .ok {
      color: var(--pz-ok);
      font-size: var(--pz-text-sm);
      font-weight: 700;
      margin: 0;
    }
    .err {
      color: var(--pz-danger);
      font-size: var(--pz-text-sm);
      font-weight: 700;
      margin: 0;
    }
  `,
})
export class SciencePage {
  readonly filter = signal<'todos' | 'otros' | ReferenceSource>('todos');
  readonly list = computed(() =>
    this.filter() === 'todos'
      ? REFERENCES
      : this.filter() === 'otros'
        ? REFERENCES.filter((r) => r.source === 'Libro / programa' || r.source === 'Otra revista')
        : REFERENCES.filter((r) => r.source === this.filter()),
  );
  readonly url = pubmedUrl;
  readonly filterOptions = [
    { value: 'jscr', label: 'Solo la revista de fuerza y acondicionamiento' },
    { value: 'reviews', label: 'Solo revisiones que juntan varios estudios' },
  ];
  readonly activeFilters = computed(() => [...(this.jscr() ? ['jscr'] : []), ...(this.reviews() ? ['reviews'] : [])]);

  setFilter(value: string, checked: boolean) {
    (value === 'jscr' ? this.jscr : this.reviews).set(checked);
  }

  private readonly pubmed = inject(PubmedService);
  q = '';
  readonly jscr = signal(false);
  readonly reviews = signal(true);
  readonly searching = signal(false);
  readonly searched = signal(false);
  readonly searchError = signal('');
  readonly results = signal<PubmedArticle[]>([]);
  readonly verifying = signal(false);
  readonly checks = signal<Record<string, Verification>>({});

  constructor() {
    addIcons({ checkmarkCircle, openOutline, searchOutline });
  }

  async search() {
    if (this.searching()) return;
    this.searching.set(true);
    this.searchError.set('');
    try {
      this.results.set(await this.pubmed.search(this.q, { jscr: this.jscr(), reviewsOnly: this.reviews() }));
      this.searched.set(true);
    } catch {
      this.searchError.set('No se pudo consultar PubMed. Revisa tu internet.');
    } finally {
      this.searching.set(false);
    }
  }

  async verifyAll() {
    this.verifying.set(true);
    try {
      for (const r of REFERENCES.filter((x) => x.source === 'PubMed' || x.source === 'JSCR')) {
        const v = await this.pubmed.verify(r);
        this.checks.update((c) => ({ ...c, [r.id]: v }));
      }
    } catch {
      this.searchError.set('No se pudo consultar PubMed. Revisa tu internet.');
    } finally {
      this.verifying.set(false);
    }
  }
}
