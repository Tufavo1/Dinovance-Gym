import { Component, computed, input } from '@angular/core';

/** Marcador de carga con la paleta de la app: tarjetas o líneas grises. Se anuncia como "Cargando". */
@Component({
  selector: 'app-skeleton',
  template: `
    <div class="sk" role="status" [attr.aria-label]="label()">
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
    .card {
      height: 84px;
      border-radius: var(--pz-radius-card);
    }
    .card.thin {
      height: 20px;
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
