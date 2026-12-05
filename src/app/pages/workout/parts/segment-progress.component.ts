import { Component, computed, input } from '@angular/core';

/** Barra de progreso segmentada: un tramo por ejercicio. Decorativa: el título ya dice "1 / 6". */
@Component({
  selector: 'app-segment-progress',
  template: `
    <div class="bar" aria-hidden="true">
      @for (s of segments(); track $index) {
        <span class="seg" [class.done]="s === 'done'" [class.now]="s === 'now'"></span>
      }
    </div>
  `,
  styles: `
    .bar {
      display: flex;
      gap: var(--pz-space-1);
      padding: var(--pz-space-2) var(--pz-space-4) var(--pz-space-3);
      background: var(--pz-bg);
    }
    .seg {
      flex: 1;
      height: 12px;
      box-sizing: border-box;
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: var(--pz-radius-pill);
      background: var(--pz-paper);
    }
    .seg.done {
      background: var(--pz-accent);
    }
    .seg.now {
      background: var(--pz-yellow);
    }
  `,
})
export class SegmentProgressComponent {
  readonly total = input.required<number>();
  /** Posición (0..n-1) del ejercicio actual; con `complete` todos los tramos quedan llenos. */
  readonly current = input.required<number>();
  readonly complete = input(false);

  readonly segments = computed<('done' | 'now' | 'todo')[]>(() =>
    Array.from({ length: Math.max(0, this.total()) }, (_, i) =>
      this.complete() || i < this.current() ? 'done' : i === this.current() ? 'now' : 'todo',
    ),
  );
}
