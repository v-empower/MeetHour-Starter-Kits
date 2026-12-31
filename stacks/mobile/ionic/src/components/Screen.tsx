// The frame of every screen: Ionic's page with a header (back button, title, buttons on the right) and scrolling content.
import type { ReactNode, Ref } from 'react';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonPage, IonTitle, IonToolbar } from '@ionic/react';

export function Screen({ title, back, start, end, children, padded = true, contentRef, header = true }: {
  title?: ReactNode; back?: string; start?: ReactNode; end?: ReactNode; children: ReactNode; padded?: boolean;
  contentRef?: Ref<HTMLIonContentElement>; header?: boolean;
}) {
  return (
    <IonPage>
      {header ? (
        <IonHeader className="ion-no-border kit-header">
          <IonToolbar>
            {back || start ? (
              <IonButtons slot="start">
                {back ? <IonBackButton defaultHref={back} text="" aria-label="Back" /> : null}
                {start}
              </IonButtons>
            ) : null}
            {title ? <IonTitle>{title}</IonTitle> : null}
            {end ? <IonButtons slot="end">{end}</IonButtons> : null}
          </IonToolbar>
        </IonHeader>
      ) : null}
      <IonContent ref={contentRef}>
        <div className={padded ? 'kit-screen' : 'kit-screen kit-screen--flush'}>{children}</div>
      </IonContent>
    </IonPage>
  );
}
