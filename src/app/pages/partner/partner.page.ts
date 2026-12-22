import { Component, computed, inject, signal, viewChild, type ElementRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AlertController } from '@ionic/angular/alert-controller';
import { IonBackButton } from '@ionic/angular/ion-back-button';
import { IonButton } from '@ionic/angular/ion-button';
import { IonButtons } from '@ionic/angular/ion-buttons';
import { IonCard } from '@ionic/angular/ion-card';
import { IonCardContent } from '@ionic/angular/ion-card-content';
import { IonCardHeader } from '@ionic/angular/ion-card-header';
import { IonCardTitle } from '@ionic/angular/ion-card-title';
import { IonContent } from '@ionic/angular/ion-content';
import { IonHeader } from '@ionic/angular/ion-header';
import { IonTitle } from '@ionic/angular/ion-title';
import { IonToggle } from '@ionic/angular/ion-toggle';
import { IonToolbar } from '@ionic/angular/ion-toolbar';
import { ToastController } from '@ionic/angular/toast-controller';
import type { ViewDidEnter } from '@ionic/angular';

import { quotaMessage } from '../../core/quota-error';
import { ExerciseService } from '../../core/exercise.service';
import { OwnExerciseUi } from '../../shared/own-exercise-ui.service';
import { exerciseName } from '../../core/routine/exercise-names';
import { volumeKeyName } from '../../core/anatomy/muscles';
import {
  PartnerService,
  type AcceptedShare,
  type PartnerLink,
  type PartnerSummary,
  type ShareOffer,
  type ShareOffers,
} from '../../core/partner.service';
import { RoutineService, type RoutineSummary } from '../../core/routine.service';
import { StatsService, type Stats } from '../../core/stats.service';
import { truncateText } from '../../core/truncate-text';
import { isoDate } from '../../core/analysis/weekly-report';
import { presentFeedbackToast } from '../../shared/feedback-toast';
import { formatDay } from '../../shared/format';
import { ExplainComponent } from '../workout/parts/explain.component';
import { SkeletonComponent } from '../../shared/skeleton.component';
import { StateMessageComponent } from '../../shared/state-message.component';
import { TabBarComponent } from '../../shared/tab-bar.component';

/** Largo máximo del nombre que se muestra de quien invita. */
const INVITER_NAME_MAX = 40;

interface CompareRow {
  week: string;
  mine: number;
  partner: number;
}

/**
 * Pareja de entrenamiento: vínculo opcional entre los dos perfiles. Permite compartir una rutina
 * (copia sin cargas) y, solo si ambos lo activan, comparar un resumen semanal. Los registros de
 * cada persona siguen siendo privados y nunca se mezclan.
 */
@Component({
  selector: 'app-partner',
  imports: [
    FormsModule,
    ExplainComponent,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonBackButton,
    IonContent,
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardContent,
    IonButton,
    SkeletonComponent,
    StateMessageComponent,
    IonToggle,
    RouterLink,
    TabBarComponent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/tu" text="Volver"></ion-back-button></ion-buttons>
        <ion-title>Mi pareja</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <div class="page">
        @if (loading()) {
          <app-skeleton [rows]="3"></app-skeleton>
        } @else if (error()) {
          <app-state-message
            kind="error"
            title="No se pudo cargar el vínculo"
            text="Revisa tu internet e inténtalo de nuevo."
            actionLabel="Reintentar"
            (action)="load()"
          ></app-state-message>
        } @else {
          <p class="hint">Tus registros son solo tuyos. El vínculo es opcional.</p>
          <app-explain label="Más detalles">
            Cada quien tiene su perfil, sus rutinas, sus cargas y sus informes. Los registros de una persona nunca se
            usan para recomendarle algo a la otra.
          </app-explain>

          @if (received().length > 0) {
            <ion-card class="pz-fill-yellow">
              <ion-card-header><ion-card-title>Invitaciones recibidas</ion-card-title></ion-card-header>
              <ion-card-content>
                <ul class="invites">
                  @for (r of received(); track r.link_id) {
                    <li>
                      <p>{{ inviterName(r) }} quiere vincular su cuenta con la tuya.</p>
                      @if (r.partner_email_masked) {
                        <p class="hint inviter-mail">Correo: {{ r.partner_email_masked }}</p>
                      }
                      <p class="hint">
                        Es el nombre que esa cuenta eligió: no está verificado. Acepta solo si esperabas esta
                        invitación.
                      </p>
                      <ion-button expand="block" [disabled]="busy()" (click)="respond(true, r)"
                        >Aceptar a {{ inviterName(r) }}</ion-button
                      >
                      <ion-button expand="block" fill="outline" [disabled]="busy()" (click)="respond(false, r)"
                        >Rechazar a {{ inviterName(r) }}</ion-button
                      >
                    </li>
                  }
                </ul>
              </ion-card-content>
            </ion-card>
          }

          @if (!link()) {
            <ion-card class="pz-fill-section">
              <ion-card-header><ion-card-title>Vincular cuentas</ion-card-title></ion-card-header>
              <ion-card-content>
                <p class="hint">Escribe el correo con el que se registró tu pareja.</p>
                <p class="hint" id="partner-invite-rules">
                  La otra persona debe tener una cuenta con el correo confirmado. La invitación caduca a los 7 días.
                </p>
                <app-explain label="Más detalles">
                  Si ya tiene cuenta y no está vinculada, verá la invitación dentro de la app.
                </app-explain>
                <form (ngSubmit)="invite()" novalidate>
                  <div class="pz-field">
                    <label class="pz-label" for="partner-email">Correo de tu pareja</label>
                    <input
                      id="partner-email"
                      name="partner-email"
                      class="pz-input"
                      type="email"
                      inputmode="email"
                      autocomplete="off"
                      [value]="email()"
                      (input)="email.set($any($event.target).value); emailError.set('')"
                      [attr.aria-invalid]="emailError() ? 'true' : null"
                      [attr.aria-describedby]="emailError() ? 'partner-email-error' : null"
                    />
                    @if (emailError()) {
                      <p class="field-error" id="partner-email-error" role="alert">{{ emailError() }}</p>
                    }
                  </div>
                  <ion-button expand="block" type="submit" [disabled]="busy()">Enviar invitación</ion-button>
                </form>
                @if (inviteNote()) {
                  <p class="hint">{{ inviteNote() }}</p>
                }
              </ion-card-content>
            </ion-card>
          } @else if (link(); as l) {
            <ion-card [class]="l.status === 'aceptada' ? 'pz-fill-section' : 'pz-fill-yellow'">
              <ion-card-header
                ><ion-card-title>{{ linkTitle(l) }}</ion-card-title></ion-card-header
              >
              <ion-card-content>
                @if (l.status === 'pendiente' && l.i_invited) {
                  <p>Invitación enviada. Verás su nombre cuando la acepte.</p>
                  <ion-button expand="block" fill="outline" [disabled]="busy()" (click)="unlink()"
                    >Cancelar invitación</ion-button
                  >
                } @else {
                  <p>Cuentas vinculadas.</p>
                  <ion-toggle [checked]="l.i_share" [disabled]="busy()" (ionChange)="setSharing($event.detail.checked)">
                    Compartir mi resumen semanal
                  </ion-toggle>
                  <p class="hint">Compartes sesiones, minutos y series. Nunca tus cargas, medidas ni salud.</p>
                  <app-explain label="Más detalles">
                    Solo se comparte cuántas veces entrenaste, los minutos y las series por grupo muscular. Nunca tus
                    pesos, repeticiones, medidas ni datos de salud.
                  </app-explain>
                  <ion-button expand="block" color="danger" [disabled]="busy()" (click)="unlink()"
                    >Desvincular</ion-button
                  >
                }
              </ion-card-content>
            </ion-card>

            @if (l.status === 'aceptada') {
              @if (offersError()) {
                <ion-card>
                  <ion-card-content>
                    <app-state-message
                      kind="error"
                      title="No se pudieron cargar las rutinas ofrecidas"
                      actionLabel="Reintentar"
                      (action)="reloadOffers()"
                    ></app-state-message>
                  </ion-card-content>
                </ion-card>
              }
              @if (accepted(); as a) {
                <ion-card class="pz-fill-mint">
                  <ion-card-header><ion-card-title>Rutina agregada</ion-card-title></ion-card-header>
                  <ion-card-content>
                    <div #acceptedBox class="result" role="status" tabindex="-1">
                      <p>Se agregó como rutina inactiva.</p>
                      @if (a.skipped.length > 0) {
                        <p>
                          No se copiaron {{ a.skipped.length }}
                          {{ a.skipped.length === 1 ? 'ejercicio' : 'ejercicios' }} (no son compatibles contigo):
                        </p>
                        <ul>
                          @for (n of a.skipped; track n) {
                            <li>{{ n }}</li>
                          }
                        </ul>
                      }
                      <ion-button expand="block" fill="outline" [routerLink]="['/rutina', a.routineId]"
                        >Ver la rutina</ion-button
                      >
                    </div>
                  </ion-card-content>
                </ion-card>
              }
              @if (offers().received.length > 0) {
                <ion-card>
                  <ion-card-header><ion-card-title>Rutinas que te ofrecieron</ion-card-title></ion-card-header>
                  <ion-card-content>
                    @for (o of offers().received; track o.id) {
                      <div class="offer" role="group" [attr.aria-label]="'Oferta: ' + o.routine_name">
                        <p class="offer-name">{{ o.routine_name }}</p>
                        <p class="hint">Te la ofrece {{ l.partner_name || 'tu pareja' }}.</p>
                        <div class="offer-actions">
                          <ion-button
                            [disabled]="busy()"
                            [attr.aria-label]="'Aceptar ' + o.routine_name"
                            (click)="acceptOffer(o)"
                            >Aceptar</ion-button
                          >
                          <ion-button
                            fill="outline"
                            [disabled]="busy()"
                            [attr.aria-label]="'Rechazar ' + o.routine_name"
                            (click)="declineOffer(o)"
                            >Rechazar</ion-button
                          >
                        </div>
                      </div>
                    }
                  </ion-card-content>
                </ion-card>
              }
            }

            @if (l.status === 'aceptada') {
              <ion-card>
                <ion-card-header><ion-card-title>Compartir una rutina</ion-card-title></ion-card-header>
                <ion-card-content>
                  @if (routines().length === 0) {
                    <p>Aún no tienes rutinas para compartir.</p>
                  } @else {
                    <div class="pz-field">
                      <label class="pz-label" for="partner-routine">Rutina</label>
                      <select
                        id="partner-routine"
                        class="pz-input"
                        [value]="routineId() ?? ''"
                        (change)="routineId.set($any($event.target).value)"
                      >
                        @for (r of routines(); track r.id) {
                          <option [value]="r.id">{{ r.name }}{{ r.is_active ? ' (en uso)' : '' }}</option>
                        }
                      </select>
                    </div>
                    <ion-button expand="block" [disabled]="busy() || !routineId()" (click)="share()"
                      >Enviar una copia a {{ l.partner_name }}</ion-button
                    >
                  }
                  <p class="hint">Va como oferta y sin cargas. {{ l.partner_name }} decide.</p>
                  <app-explain label="Más detalles">
                    Si la acepta, recibe una copia inactiva con los mismos ejercicios, series y repeticiones, sin
                    ninguna carga. Los ejercicios que no sean compatibles con lo que declaró no se copian.
                  </app-explain>
                  @if (pendingSent().length > 0) {
                    <h3 class="sub">Ofertas enviadas</h3>
                    <ul class="sent" aria-label="Ofertas enviadas pendientes">
                      @for (o of pendingSent(); track o.id) {
                        <li>{{ o.routine_name }}: pendiente</li>
                      }
                    </ul>
                  }
                </ion-card-content>
              </ion-card>

              <ion-card>
                <ion-card-header><ion-card-title>Comparación (opcional)</ion-card-title></ion-card-header>
                <ion-card-content>
                  <ion-toggle [checked]="compare()" (ionChange)="toggleCompare($event.detail.checked)">
                    Ver nuestra comparación semanal
                  </ion-toggle>
                  @if (compare()) {
                    @if (comparing()) {
                      <app-skeleton [rows]="2" [heading]="false"></app-skeleton>
                    } @else if (summary(); as s) {
                      @if (!s.available) {
                        <p>
                          {{
                            s.reason === 'no_comparte'
                              ? l.partner_name + ' no tiene activado compartir su resumen.'
                              : 'El vínculo aún no está aceptado.'
                          }}
                        </p>
                      } @else {
                        <table>
                          <caption>
                            Entrenamientos por semana
                          </caption>
                          <thead>
                            <tr>
                              <th scope="col">Semana del</th>
                              <th scope="col">Yo</th>
                              <th scope="col">{{ l.partner_name }}</th>
                            </tr>
                          </thead>
                          <tbody>
                            @for (row of sessionRows(); track row.week) {
                              <tr>
                                <td>{{ day(row.week) }}</td>
                                <td>{{ row.mine }}</td>
                                <td>{{ row.partner }}</td>
                              </tr>
                            }
                          </tbody>
                        </table>
                        <table>
                          <caption>
                            Series por grupo muscular (últimos días)
                          </caption>
                          <thead>
                            <tr>
                              <th scope="col">Grupo</th>
                              <th scope="col">Yo</th>
                              <th scope="col">{{ l.partner_name }}</th>
                            </tr>
                          </thead>
                          <tbody>
                            @for (row of muscleRows(); track row.week) {
                              <tr>
                                <td>{{ row.week }}</td>
                                <td>{{ row.mine }}</td>
                                <td>{{ row.partner }}</td>
                              </tr>
                            }
                          </tbody>
                        </table>
                        <p class="hint">Solo constancia y cantidad de series. No se comparan cargas.</p>
                      }
                    }
                  }
                </ion-card-content>
              </ion-card>
            }
          }
        }
      </div>
    </ion-content>

    <app-tab-bar active="tu"></app-tab-bar>
  `,
  styles: `
    .invites {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .invites li + li {
      margin-top: var(--pz-space-4);
    }
    ion-card {
      margin: var(--pz-space-3) 0 var(--pz-space-4);
    }
    ion-button {
      margin-top: 10px;
    }
    ion-toggle {
      width: 100%;
      min-height: var(--pz-target);
    }
    .offer {
      margin-top: var(--pz-space-3);
      padding: var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
      background: var(--pz-surface);
    }
    .offer-name {
      margin: 0;
      font-family: var(--pz-font-display);
      font-size: var(--pz-display-1);
      font-weight: 700;
      line-height: 1.1;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      overflow-wrap: anywhere;
    }
    .offer .hint {
      margin: var(--pz-space-1) 0 0;
    }
    .offer-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--pz-space-2);
    }
    .offer-actions ion-button {
      flex: 1 1 120px;
      min-height: var(--pz-target);
    }
    .result:focus {
      outline: 3px solid var(--pz-ink);
      outline-offset: 2px;
    }
    .sub {
      font-size: 1.4rem;
      margin: var(--pz-space-4) 0 var(--pz-space-1);
    }
    .sent {
      margin: 0;
      padding-left: 20px;
    }
    table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
      overflow: hidden;
      font-size: var(--pz-text-md);
      margin-top: var(--pz-space-4);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-control);
    }
    caption {
      text-align: left;
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      padding-bottom: var(--pz-space-2);
    }
    thead th {
      background: var(--pz-section);
      color: var(--pz-ink);
    }
    th,
    td {
      text-align: left;
      padding: var(--pz-space-2) var(--pz-space-2);
      border-bottom: 1px solid var(--pz-line);
      overflow-wrap: anywhere;
    }
    tbody tr:last-child td {
      border-bottom: 0;
    }
    td:not(:first-child) {
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-lg);
      font-weight: 700;
    }
  `,
})
export class PartnerPage implements ViewDidEnter {
  private readonly partner = inject(PartnerService);
  private readonly routineService = inject(RoutineService);
  private readonly statsService = inject(StatsService);
  private readonly toasts = inject(ToastController);
  private readonly alerts = inject(AlertController);
  private readonly exercises = inject(ExerciseService);
  private readonly ownUi = inject(OwnExerciseUi);
  private readonly acceptedBox = viewChild<ElementRef<HTMLElement>>('acceptedBox');

  readonly offers = signal<ShareOffers>({ received: [], sent: [] });
  readonly offersError = signal(false);
  readonly accepted = signal<{ routineId: string; skipped: string[] } | null>(null);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly links = signal<PartnerLink[]>([]);
  /** Vínculo principal: el aceptado o, si no hay, mi invitación enviada pendiente. */
  readonly link = computed<PartnerLink | null>(
    () => this.links().find((l) => l.status === 'aceptada') ?? this.links().find((l) => l.i_invited) ?? null,
  );
  /** Invitaciones recibidas pendientes (solo mientras no haya un vínculo aceptado). */
  readonly received = computed<PartnerLink[]>(() =>
    this.link()?.status === 'aceptada' ? [] : this.links().filter((l) => l.status === 'pendiente' && !l.i_invited),
  );
  readonly email = signal('');
  /** Tras invitar: el servidor no revela si el correo tiene cuenta, así que el texto tampoco. */
  readonly inviteNote = signal('');
  readonly emailError = signal('');
  readonly routines = signal<RoutineSummary[]>([]);
  readonly routineId = signal<string | null>(null);
  readonly compare = signal(false);
  readonly comparing = signal(false);
  readonly summary = signal<PartnerSummary | null>(null);
  readonly sessionRows = signal<CompareRow[]>([]);
  readonly muscleRows = signal<CompareRow[]>([]);

  day = (iso: string) => formatDay(iso);

  pendingSent(): ShareOffer[] {
    return this.offers().sent.filter((o) => o.status === 'pendiente');
  }

  ionViewDidEnter() {
    void this.load();
  }

  async load() {
    this.error.set('');
    this.loading.set(true);
    try {
      const [links, routines] = await Promise.all([this.partner.links(), this.routineService.list().catch(() => [])]);
      this.links.set(links);
      this.routines.set(routines);
      this.routineId.set(routines.find((r) => r.is_active)?.id ?? routines[0]?.id ?? null);
      if (this.link()?.status === 'aceptada') await this.reloadOffers();
    } catch {
      this.error.set('No se pudo cargar el vínculo. Revisa tu internet.');
    } finally {
      this.loading.set(false);
    }
  }

  async reloadOffers() {
    try {
      this.offers.set(await this.partner.offers());
      this.offersError.set(false);
    } catch {
      this.offersError.set(true);
    }
  }

  async acceptOffer(o: ShareOffer) {
    this.busy.set(true);
    try {
      const res: AcceptedShare = await this.partner.acceptOffer(o.id);
      await this.exercises.ensureLoaded().catch(() => undefined);
      const byId = this.exercises.byId();
      const names = res.skipped.map((s) => {
        const ex = byId.get(s.exercise_id);
        return ex ? exerciseName(ex) : 'Un ejercicio';
      });
      this.accepted.set({ routineId: res.routine_id, skipped: names });
      await this.reloadOffers();
      await this.toast('Se agregó como rutina inactiva.');
      setTimeout(() => this.acceptedBox()?.nativeElement.focus(), 0);
    } catch {
      await this.toast('No se pudo aceptar la oferta. Inténtalo de nuevo.', 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  async declineOffer(o: ShareOffer) {
    const alert = await this.alerts.create({
      header: 'Rechazar oferta',
      message: `No se agregará "${o.routine_name}" a tus rutinas.`,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: 'Rechazar', role: 'confirm' },
      ],
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role !== 'confirm') return;
    this.busy.set(true);
    try {
      await this.partner.declineOffer(o.id);
      await this.reloadOffers();
      await this.toast('Oferta rechazada.');
    } catch {
      await this.toast('No se pudo rechazar. Inténtalo de nuevo.', 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  async invite() {
    const email = this.email().trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      this.emailError.set('Escribe un correo válido, por ejemplo nombre@correo.com.');
      return;
    }
    this.emailError.set('');
    this.inviteNote.set('');
    const ok = await this.run(
      () => this.partner.invite(email),
      'Listo. Si existe una cuenta libre con ese correo, recibirá la invitación.',
      (e) =>
        quotaMessage(e) ??
        'No se pudo enviar: revisa que no sea tu propio correo y que no tengas ya un vínculo o una invitación.',
    );
    if (ok) {
      this.email.set('');
      this.inviteNote.set(
        'Si existe una cuenta libre con ese correo, recibirá la invitación. Si no la recibe, revisa con tu pareja que el correo sea el de su cuenta.',
      );
    }
  }

  /** Título de la tarjeta: sin nombre mientras mi invitación está pendiente (no se revela quién es). */
  linkTitle(l: PartnerLink): string {
    if (l.status === 'pendiente' && l.i_invited) return 'Invitación pendiente';
    return l.partner_name?.trim() || 'Tu pareja';
  }

  /** Nombre que eligió quien invita: lo escribe esa cuenta, así que se recorta y no es un dato verificado. */
  inviterName(l: PartnerLink): string {
    return truncateText(l.partner_name?.trim() || 'Una cuenta', INVITER_NAME_MAX);
  }

  respond(accept: boolean, l: PartnerLink) {
    void this.run(
      () => this.partner.respond(l.link_id, accept),
      accept ? 'Cuentas vinculadas.' : 'Invitación rechazada.',
    );
  }

  setSharing(share: boolean) {
    void this.run(
      () => this.partner.setSharing(share),
      share ? 'Tu resumen semanal ahora es visible para tu pareja.' : 'Dejaste de compartir tu resumen.',
    );
  }

  async unlink() {
    const l = this.link();
    if (!l) return;
    const cancelingInvite = l.status === 'pendiente' && l.i_invited;
    const alert = await this.alerts.create({
      header: cancelingInvite ? 'Cancelar invitación' : 'Desvincular',
      message: cancelingInvite
        ? '¿Cancelar la invitación enviada?'
        : 'Se quita el vínculo. Las rutinas ya compartidas y los datos de cada quien se conservan.',
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: cancelingInvite ? 'Cancelar invitación' : 'Desvincular', role: 'confirm' },
      ],
    });
    await alert.present();
    if ((await alert.onDidDismiss()).role !== 'confirm') return;
    this.compare.set(false);
    await this.run(
      () => this.partner.unlink(l.link_id),
      cancelingInvite ? 'Invitación cancelada.' : 'Vínculo eliminado.',
    );
  }

  share() {
    const id = this.routineId();
    if (!id) return;
    void this.shareFlow(id);
  }

  /** Envía la oferta; si la rutina trae ejercicios propios personales, ofrece compartirlos también. */
  async shareFlow(id: string) {
    this.busy.set(true);
    try {
      const res = await this.ownUi.shareWithOwnCheck(() => this.partner.shareRoutine(id));
      if (res === 'cancelled') return;
      await this.reloadOffers();
      this.links.set(await this.partner.links());
      await this.toast('Oferta enviada. Tu pareja debe aceptarla para recibirla.');
    } catch {
      await this.toast('No se pudo completar. Inténtalo de nuevo.', 'warning');
    } finally {
      this.busy.set(false);
    }
  }

  async toggleCompare(on: boolean) {
    this.compare.set(on);
    if (!on) return;
    this.comparing.set(true);
    try {
      const [summary, mine] = await Promise.all([this.partner.summary(8), this.statsService.load()]);
      this.summary.set(summary);
      if (summary.available) this.buildRows(summary, mine);
    } catch {
      this.compare.set(false);
      await this.toast('No se pudo cargar la comparación.', 'warning');
    } finally {
      this.comparing.set(false);
    }
  }

  /** Une mis semanas (calculadas con mis registros) con el resumen agregado de la pareja. */
  private buildRows(summary: PartnerSummary, mine: Stats) {
    const theirs = new Map((summary.weeks ?? []).map((w) => [w.week_start, w.sessions]));
    this.sessionRows.set(
      mine.weeks
        .map((w) => ({ week: isoDate(w.start), mine: w.sessions, partner: theirs.get(isoDate(w.start)) ?? 0 }))
        .reverse(),
    );
    const partnerSets = summary.muscle_sets ?? {};
    const keys = new Set([...mine.muscleSets.keys(), ...Object.keys(partnerSets)]);
    this.muscleRows.set(
      [...keys]
        .map((k) => ({ week: volumeKeyName(k), mine: mine.muscleSets.get(k) ?? 0, partner: partnerSets[k] ?? 0 }))
        .sort((a, b) => a.week.localeCompare(b.week)),
    );
  }

  private async run(
    action: () => Promise<void>,
    ok: string,
    fail: string | ((error: unknown) => string) = 'No se pudo completar. Inténtalo de nuevo.',
  ): Promise<boolean> {
    this.busy.set(true);
    try {
      await action();
      this.links.set(await this.partner.links());
      await this.toast(ok);
      return true;
    } catch (e) {
      await this.toast(typeof fail === 'function' ? fail(e) : fail, 'warning');
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  private toast(message: string, tone: 'success' | 'warning' = 'success') {
    return presentFeedbackToast(this.toasts, message, tone);
  }
}
