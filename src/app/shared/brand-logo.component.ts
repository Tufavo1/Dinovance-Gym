import { Component, input } from '@angular/core';

/** Cabecera de marca para acceso y registro: banda del color de la sección con el sticker de la marca + nombre. */
@Component({
  selector: 'app-brand-logo',
  template: `
    <div class="hero brand">
      <span class="tile" [style.width.px]="small() ? 72 : 96" [style.height.px]="small() ? 72 : 96">
        <img src="assets/icon/icon-mark.png" alt="" width="256" height="256" />
      </span>
      <img class="word" src="assets/wordmark.png" alt="Dinovance" [width]="small() ? 140 : 180" />
      @if (tagline()) {
        <p class="pz-tag">{{ tagline() }}</p>
      }
      <!-- Confeti de la marca: los cinco pasteles, solo decoración. -->
      <span class="dots" aria-hidden="true">
        <i class="pink"></i><i class="sky"></i><i class="yellow"></i><i class="mint"></i><i class="lav"></i>
      </span>
    </div>
  `,
  styles: `
    .brand {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      padding: max(env(safe-area-inset-top), 24px) 16px 40px;
    }
    /* La marca ya es un sticker (recuadro crema con borde y sombra de tinta): se ve igual en claro y oscuro,
       sin invertir colores. */
    .tile {
      display: block;
    }
    .tile img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .word {
      height: auto;
    }
    p {
      margin: 0;
      max-width: 100%;
      text-align: center;
    }
    .dots {
      display: flex;
      gap: var(--pz-space-2);
    }
    .dots i {
      width: 16px;
      height: 16px;
      box-sizing: border-box;
      border: var(--pz-border-control) solid var(--pz-ink);
      border-radius: 50%;
    }
    .dots .pink {
      background: var(--pz-pink);
    }
    .dots .sky {
      background: var(--pz-sky);
    }
    .dots .yellow {
      background: var(--pz-yellow);
    }
    .dots .mint {
      background: var(--pz-mint);
    }
    .dots .lav {
      background: var(--pz-lav);
    }
  `,
})
export class BrandLogoComponent {
  readonly small = input(false);
  readonly tagline = input('');
}
