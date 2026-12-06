import { Component, computed, input } from '@angular/core';

/** Marcador de carga con la paleta de la app: tarjetas o líneas grises. Se anuncia como "Cargando". */
@Component({
  selector: 'app-skeleton',
  template: `
    <div class="sk" role="status" [attr.aria-label]="label()">
      <span class="say" aria-hidden="true">{{ label() }}…</span>
      @if (heading()) {
        <span class="bone title"></span>
        <span class="bone line short"></span>
      }
      @for (r of rowList(); track r) {
        <span class="bone card" [class.thin]="variant() === 'line'"></span>
      }
    </div>
  `,
  styles: `
    .sk {
      display: flex;
      flex-direction: column;
      gap: var(--pz-space-3);
      padding: var(--pz-space-2) 0;
    }
    /* Frase corta en una etiqueta del color de la sección: la espera también tiene voz. */
    .say {
      align-self: flex-start;
      padding: 0 var(--pz-space-3);
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-pill);
      background: var(--pz-section);
      color: var(--pz-ink);
      font-family: var(--pz-font-display);
      font-size: var(--pz-text-md);
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      transform: rotate(-2deg);
    }
    .bone {
      display: block;
      border-radius: var(--pz-radius-control);
      background: linear-gradient(90deg, var(--pz-line) 0%, var(--pz-surface) 50%, var(--pz-line) 100%);
      background-size: 200% 100%;
      animation: sk-shimmer 1.4s var(--pz-ease) infinite;
    }
    .title {
      height: 36px;
      width: 70%;
    }
    .line.short {
      height: 16px;
      width: 45%;
    }
    /* Tarjeta de espera: sticker con borde de tinta y una mancha pastel donde irá el ícono. */
    .card {
      position: relative;
      height: 84px;
      box-sizing: border-box;
      border: var(--pz-border-card) solid var(--pz-line-strong);
      border-radius: var(--pz-radius-card);
      box-shadow: var(--pz-shadow);
    }
    .card::before {
      content: '';
      position: absolute;
      left: var(--pz-space-3);
      top: 50%;
      width: 40px;
      height: 40px;
      box-sizing: border-box;
      transform: translateY(-50%);
      border: var(--pz-border-control) solid var(--pz-line-strong);
      border-radius: 50%;
      background: var(--pz-section);
    }
    .card.thin {
      height: 20px;
      box-shadow: none;
      border-width: var(--pz-border-control);
    }
    .card.thin::before {
      display: none;
    }
    @media (prefers-reduced-motion: reduce) {
      .bone {
        animation: none;
      }
    }
    @keyframes sk-shimmer {
      from {
        background-position: 200% 0;
      }
      to {
        background-position: -200% 0;
      }
    }
  `,
})
export class SkeletonComponent {
  readonly rows = input(3);
  readonly variant = input<'card' | 'line'>('card');
  readonly heading = input(true);
  readonly label = input('Cargando');
  readonly rowList = computed(() => Array.from({ length: Math.max(0, this.rows()) }, (_, i) => i));
}
