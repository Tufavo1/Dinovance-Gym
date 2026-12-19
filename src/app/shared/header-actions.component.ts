import { Component, inject, type OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonBadge } from '@ionic/angular/ion-badge';
import { IonButton } from '@ionic/angular/ion-button';
import { IonIcon } from '@ionic/angular/ion-icon';
import { addIcons } from 'ionicons';
import { chatbubbleEllipsesOutline } from 'ionicons/icons';

import { MessageService } from '../core/message.service';

/** Botón de mensajes (sobre con contador) para el encabezado de las pantallas principales. */
@Component({
  selector: 'app-header-actions',
  imports: [RouterLink, IonButton, IonIcon, IonBadge],
  template: `
    <ion-button
      routerLink="/mensajes"
      [attr.aria-label]="'Mensajes' + (msgs.unread() ? ', ' + msgs.unread() + ' sin leer' : '')"
    >
      <ion-icon slot="icon-only" name="chatbubble-ellipses-outline"></ion-icon>
      @if (msgs.unread() > 0) {
        <ion-badge color="danger" class="dot">{{ msgs.unread() > 9 ? '9+' : msgs.unread() }}</ion-badge>
      }
    </ion-button>
  `,
  styles: `
    ion-button {
      position: relative;
    }
    .dot {
      position: absolute;
      top: 2px;
      right: 0;
      min-width: 22px;
      height: 22px;
      font-size: var(--pz-text-xs);
      line-height: 18px;
      padding: 0 4px;
      text-align: center;
    }
  `,
})
export class HeaderActionsComponent implements OnInit {
  readonly msgs = inject(MessageService);

  constructor() {
    addIcons({ chatbubbleEllipsesOutline });
  }

  ngOnInit() {
    void this.msgs.refresh();
  }
}
