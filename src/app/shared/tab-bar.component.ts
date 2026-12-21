import { Component, computed, inject, input } from '@angular/core';
import { IonIcon } from '@ionic/angular/ion-icon';
import { NavController } from '@ionic/angular/nav-controller';
import { addIcons } from 'ionicons';
import { barbellOutline, calendarOutline, personCircleOutline, statsChartOutline } from 'ionicons/icons';

import { GuestModeService } from '../core/guest-mode.service';

export type TabName = 'home' | 'plan' | 'progreso' | 'tu' | 'rutinas';

interface Tab {
  name: TabName;
  label: string;
  url: string;
  icon: string;
  /** Color de la sección (--pz-sec-*): relleno de la píldora de la pestaña activa. */
  section: 'hoy' | 'plan' | 'progreso' | 'tu';
}

/** Modo invitado: solo rutinas y "Tú" (cómo funciona, apariencia y versión). */
const GUEST_TABS: readonly Tab[] = [
  { name: 'rutinas', section: 'plan', label: 'Rutinas', url: '/invitado', icon: 'barbell-outline' },
  { name: 'tu', section: 'tu', label: 'Tú', url: '/invitado/tu', icon: 'person-circle-outline' },
];

const TABS: readonly Tab[] = [
  { name: 'home', section: 'hoy', label: 'Hoy', url: '/home', icon: 'calendar-outline' },
  { name: 'plan', section: 'plan', label: 'Plan', url: '/plan', icon: 'barbell-outline' },
  { name: 'progreso', section: 'progreso', label: 'Progreso', url: '/progreso', icon: 'stats-chart-outline' },
  { name: 'tu', section: 'tu', label: 'Tú', url: '/tu', icon: 'person-circle-outline' },
];

/**
 * Barra de navegación inferior (patrón conocido de apps móviles: Ley de Jakob) con botones
 * grandes al alcance del pulgar (Ley de Fitts). Solo 4 destinos (Ley de Hick). La pestaña activa es una
 * píldora con el color pastel de su sección y borde de tinta (no depende solo del color), y la etiqueta es
 * siempre visible.
 * Es una navegación de enlaces (`nav` + `a`): así `aria-current` marca la página activa.
 */
@Component({
  selector: 'app-tab-bar',
  imports: [IonIcon],
  template: `
    <nav aria-label="Navegación principal">
      @for (t of tabs(); track t.name) {
        <a
          [href]="t.url"
          [attr.aria-label]="t.label"
          [attr.aria-current]="active() === t.name ? 'page' : null"
          [class.on]="active() === t.name"
          [style.--tab]="'var(--pz-sec-' + t.section + ')'"
          (click)="go($event, t)"
        >
          <span class="pill">
            <ion-icon [name]="t.icon" aria-hidden="true"></ion-icon>
            <span>{{ t.label }}</span>
          </span>
        </a>
      }
    </nav>
  `,
  // Ionic ordena los ion-footer con "order: 1"; la navegación va siempre al fondo, debajo de
  // cualquier barra de acciones de la pantalla. La zona segura inferior la lleva la barra.
  styles: `
    :host {
      display: block;
      order: 2;
      background: var(--pz-bg);
      border-top: var(--pz-border-card) solid var(--pz-line-strong);
      padding-bottom: var(--ion-safe-area-bottom, 0px);
    }
    nav {
      display: flex;
      max-width: 640px;
      margin: 0 auto;
      padding: 0 var(--pz-space-1);
    }
    a {
      flex: 1 1 0;
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      min-height: 64px;
      padding: var(--pz-space-1);
      color: var(--pz-text-2);
      text-decoration: none;
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-sm);
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      -webkit-tap-highlight-color: transparent;
    }
    a:focus-visible {
      outline-offset: -4px;
    }
    /* La píldora ocupa casi todo el alto del botón: objetivo táctil amplio (≥48 px). */
    .pill {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      box-sizing: border-box;
      width: 100%;
      min-height: 52px;
      padding: var(--pz-space-1) var(--pz-space-2);
      border: var(--pz-border-control) solid transparent;
      border-radius: var(--pz-radius-pill);
      line-height: 1.1;
      transition:
        background-color var(--pz-dur-1) var(--pz-ease),
        transform var(--pz-dur-1) var(--pz-ease);
    }
    ion-icon {
      font-size: 1.6rem;
    }
    /* Pestaña activa: píldora pastel de su sección, tinta encima, borde de sticker y sombra pequeña. */
    a.on .pill {
      background: var(--tab);
      border-color: var(--pz-line-strong);
      color: var(--pz-ink);
      box-shadow: 2px 2px 0 var(--pz-shadow-color);
    }
    a:active .pill {
      transform: translate(2px, 2px);
      box-shadow: none;
    }
    /* Ancho mínimo (zoom al 200 %): solo iconos; el nombre sigue disponible para lectores de pantalla. */
    @media (max-width: 260px) {
      a {
        min-height: var(--pz-target);
      }
      a .pill {
        min-height: var(--pz-target);
        padding-inline: 0;
      }
      a .pill span {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .pill {
        transition: none;
      }
      a:active .pill {
        transform: none;
      }
    }
  `,
})
export class TabBarComponent {
  private readonly nav = inject(NavController);

  private readonly guest = inject(GuestModeService);

  readonly active = input.required<TabName>();
  readonly tabs = computed(() => (this.guest.active() ? GUEST_TABS : TABS));

  constructor() {
    addIcons({ calendarOutline, barbellOutline, personCircleOutline, statsChartOutline });
  }

  /** Navega como raíz (sin animación de "avanzar") y conserva el comportamiento normal con Ctrl o clic central. */
  go(ev: MouseEvent, tab: Tab) {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    ev.preventDefault();
    void this.nav.navigateRoot(tab.url, { animated: false });
  }
}
