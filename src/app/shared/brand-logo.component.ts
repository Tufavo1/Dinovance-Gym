import { Component, input } from '@angular/core';

/** Cabecera de marca para acceso y registro: ícono sobre tarjeta clara + nombre. */
@Component({
  selector: 'app-brand-logo',
  template: `
    <div class="hero brand">
      <span class="tile" [style.width.px]="small() ? 72 : 96" [style.height.px]="small() ? 72 : 96">
        <img src="assets/icon/icon-mark.png" alt="" width="256" height="256" />
      </span>
      <img class="word" src="assets/wordmark.png" alt="Dinovance" [width]="small() ? 140 : 180" />
      @if (tagline()) {
        <p>{{ tagline() }}</p>
      }
    </div>
  `,
  styles: `
    .brand {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      padding: max(env(safe-area-inset-top), 24px) 16px 56px;
    }
    /* Recuadro de papel con línea en claro y de pizarra en oscuro (colores de la paleta). */
    .tile {
      display: flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      padding: 10px;
      border-radius: 24px;
      background: var(--pz-surface);
      border: 1px solid var(--pz-line);
    }
    .tile img {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    /* La marca es de trazo oscuro: sobre pizarra se aclara conservando el tono. */
    @media (prefers-color-scheme: dark) {
      .tile img {
        filter: invert(1) hue-rotate(180deg);
      }
    }
    .word {
      height: auto;
    }
    p {
      margin: 0;
      font-size: var(--pz-text-sm);
      color: var(--pz-chalk-2);
      text-align: center;
    }
  `,
})
export class BrandLogoComponent {
  readonly small = input(false);
  readonly tagline = input('');
}
