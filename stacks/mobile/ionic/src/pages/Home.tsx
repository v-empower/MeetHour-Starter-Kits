// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the
// theme's two feature sections and "How it works" (the web kit's home page), the shop for use cases that sell, and the
// bookings saved on this device.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { IonButton, IonIcon, useIonViewWillEnter } from '@ionic/react';
import { personOutline, settingsOutline } from 'ionicons/icons';
import { useKit } from '../KitContext';
import { useNav } from '../nav';
import { formatTime } from '../lib/fill';
import { photoUrl, type Theme } from '../lib/kit';
import { heroGradient } from '../lib/theme';
import { homeModel, type HomeModel } from '../lib/screens';
import { icon } from '../lib/icons';
import type { Mode } from '../lib/api';
import { listBookings, type SavedBooking } from '../lib/storage';
import { loadPhoto } from '../lib/photo';
import { Screen } from '../components/Screen';
import { ServerUnreachable } from '../components/problems';
import { Shop } from '../components/Shop';
import { Img } from '../components/Img';
import { Alert, Button, Card, H2, H3, Ico, ListRow, Muted } from '../components/ui';

/** The header's brand: the theme's icon (or the brand's logo) and the app name. */
export function Brand({ theme, appName }: { theme: Pick<Theme, 'logo' | 'icon'>; appName: string }) {
  return (
    <span className="kit-brand" aria-label={appName} role="heading" aria-level={1}>
      <span className="kit-brand__mark">{theme.logo ? <Img src={theme.logo} /> : <IonIcon icon={icon(theme.icon)} aria-hidden="true" />}</span>
      <span className="kit-brand__name">{appName}</span>
    </span>
  );
}

export function heroBackground(theme: Pick<Theme, 'colors'>, photo: string | null): string {
  const [a, b, c] = heroGradient(theme);
  const wash = 'linear-gradient(180deg, rgba(0,0,0,0.30), rgba(0,0,0,0.55) 50%, rgba(0,0,0,0.78))';
  return [wash, photo ? `url("${photo}") center / cover no-repeat` : null, `linear-gradient(135deg, ${a}, ${b} 55%, ${c})`].filter(Boolean).join(', ');
}

export interface HomeViewProps {
  m: HomeModel; appName: string; mode: Mode | null; hero: string; nounPlural: string;
  recent?: SavedBooking[]; problem?: ReactNode; shop?: ReactNode;
  onCta?: () => void; onHow?: () => void; onHost?: () => void; onOpenBooking?: (id: string) => void;
}

export function HomeView({ m, appName, mode, hero, nounPlural, recent = [], problem, shop, onCta, onHow, onHost, onOpenBooking }: HomeViewProps) {
  return (
    <div className="kit-home">
      <header className="kit-hero" style={{ '--kit-hero': hero } as CSSProperties} data-testid="hero">
        {mode === 'demo' ? (
          <span className="kit-ribbon"><span className="kit-ribbon__dot" />Demo mode: sample data and a 10-minute test meeting</span>
        ) : null}
        <p className="kit-hero__kicker">{m.kicker}</p>
        <h1 className="kit-hero__title">{m.title}</h1>
        <p className="kit-hero__lead">{m.lead}</p>
        <div className="kit-stack">
          <Button title={m.cta} iconEnd="arrow-right" onClick={onCta} testId="cta" />
          <Button title="How it works" variant="onDark" onClick={onHow} />
        </div>
      </header>

      {problem || recent.length ? (
        <div className="kit-section">
          {problem}
          {recent.length ? (
            <Card>
              <H2>Your {nounPlural}</H2>
              {recent.map((b) => <ListRow key={b.id} title={b.title} subtitle={formatTime(b.startsAt)} onClick={() => onOpenBooking?.(b.id)} />)}
            </Card>
          ) : null}
        </div>
      ) : null}

      {m.shop && shop ? <div className="kit-section" data-testid="home-shop">{shop}</div> : null}

      <div className="kit-section kit-section--surface">
        <H2>{m.featuresTitle}</H2>
        <Muted>{m.featuresText}</Muted>
        {m.features.map(({ title, text, icon: name }) => (
          <Card key={title}>
            <Ico name={name} />
            <H3>{title}</H3>
            <Muted>{text}</Muted>
          </Card>
        ))}
      </div>

      <div className="kit-section" id="how">
        <H2>How it works</H2>
        <Muted>{m.howText}</Muted>
        {m.steps.map(({ title, text }, i) => (
          <Card key={title}>
            <span className="kit-step">{i + 1}</span>
            <H3>{title}</H3>
            <Muted>{text}</Muted>
          </Card>
        ))}
      </div>

      <div className="kit-section kit-band">
        <h2 className="kit-h2 kit-band__title">{m.videoTitle}</h2>
        <p className="kit-band__text">{m.videoText}</p>
        {m.videoFeatures.map(({ title, text, icon: name }) => (
          <div key={title} className="kit-band__card">
            <Ico name={name} band />
            <h3 className="kit-h3 kit-band__title">{title}</h3>
            <p className="kit-band__text">{text}</p>
          </div>
        ))}
        <p className="kit-band__summary">{m.summary}</p>
        <Button title={m.cta} onClick={onCta} />
      </div>

      <footer className="kit-footer">
        <p className="kit-body">© {new Date().getFullYear()} {appName}{mode === 'demo' ? ' · Demo mode' : ''}</p>
        {/* White-label kits carry no Meet Hour credit (homeModel). */}
        <p className="kit-muted kit-small" data-testid="credit">{m.credit}</p>
        <button type="button" className="kit-link" onClick={onHost}>{m.hostLink}</button>
      </footer>
    </div>
  );
}

export default function Home() {
  const { theme, useCase: u, appName, mode, server, serverError, refreshServer, payments, apiBase, source } = useKit();
  const nav = useNav();
  const content = useRef<HTMLIonContentElement>(null);
  const [saved, setSaved] = useState<SavedBooking[]>([]);
  const [heroPhoto, setHeroPhoto] = useState<string | null>(null);
  const m = homeModel({ theme, useCase: u, appName }, payments);

  useIonViewWillEnter(() => {
    listBookings().then(setSaved);
  });

  const recent = saved.filter((b) => Date.parse(b.startsAt) + b.durationMin * 60_000 > Date.now() - 60 * 60_000);
  // The shop's order form starts with the name and e-mail of the latest booking on this device.
  const buyer = saved.find((b) => b.name || b.email) ?? null;
  const photo = photoUrl(theme, apiBase);
  // The theme photo (native HTTP on phones, see src/lib/photo.ts); until it loads, or when it cannot, the theme gradient.
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    setHeroPhoto(null);
    loadPhoto(photo).then((url) => {
      made = url && url.startsWith('blob:') ? url : null;
      if (live) setHeroPhoto(url);
      else if (made) URL.revokeObjectURL(made);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [photo, server]);

  const how = () => {
    const el = document.getElementById('how');
    if (el) content.current?.scrollToPoint(0, el.offsetTop - 8, 400);
  };

  return (
    <Screen
      contentRef={content}
      padded={false}
      start={<Brand theme={theme} appName={appName} />}
      end={
        <>
          <IonButton onClick={() => nav.push('/host')} aria-label={`${u.hostLabel} dashboard`} className="kit-host-button">
            <IonIcon icon={personOutline} slot="start" aria-hidden="true" />
            {u.hostLabel}
          </IonButton>
          <IonButton onClick={() => nav.push('/settings')} aria-label="Settings">
            <IonIcon icon={settingsOutline} slot="icon-only" />
          </IonButton>
        </>
      }
    >
      <HomeView
        m={m}
        appName={appName}
        mode={mode}
        hero={heroBackground(theme, heroPhoto)}
        nounPlural={u.session.nounPlural}
        recent={recent}
        problem={
          server === 'unreachable' ? (
            <ServerUnreachable error={serverError} apiBase={apiBase} bundled={source === 'bundled'} onRetry={refreshServer} onSettings={() => nav.push('/settings')} />
          ) : server === 'error' && serverError ? <Alert tone="error">{serverError.message}</Alert> : null
        }
        shop={m.shop ? <Shop prefill={buyer} /> : null}
        onCta={() => nav.push(m.ctaTarget)}
        onHow={how}
        onHost={() => nav.push('/host')}
        onOpenBooking={(id) => nav.push(`/waiting/${encodeURIComponent(id)}`)}
      />
    </Screen>
  );
}
