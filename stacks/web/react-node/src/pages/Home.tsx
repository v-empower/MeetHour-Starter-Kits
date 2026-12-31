// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action,
// the theme's two feature sections and "How it works".
import { Link } from 'react-router';
import Shell from '../components/Shell';
import Icon from '../components/Icon';
import Shop from '../components/Shop';
import { useFill, useKit, usePageTitle } from '../kit-data';

export default function Home() {
  const { theme: t, useCase: u, mode, payments: p } = useKit();
  const fill = useFill();
  usePageTitle(null);
  const cta = u.flow === 'queue' || u.pages.includes('book') ? '/book' : '/host';
  return (
    <Shell>
      <section className="hero" style={{ backgroundImage: `url(/${t.photo})` }}>
        <div className="wrap">
          {mode === 'demo' ? <span className="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span> : null}
          <div className="kicker">{t.texts.title}</div>
          <h1>{t.texts.text1}</h1>
          <p>{t.texts.text2}</p>
          <div className="actions">
            <Link discover="none" className="btn" to={cta}>{fill(u.copy.cta)} →</Link>
            <a className="btn secondary" href="#how">How it works</a>
          </div>
        </div>
      </section>

      {p?.mode === 'products' ? (
        <section className="section" id="shop">
          <div className="wrap"><Shop copy={u.copy.shop ?? {}} pay={u.copy.pay ?? {}} provider={p.provider} icon={u.key === 'fundraising' ? 'heart' : 'shopping-bag'} /></div>
        </section>
      ) : null}

      <section className="section surface">
        <div className="wrap">
          <h2>{t.texts.features_title}</h2>
          <p className="lead">{t.texts.features_text}</p>
          <div className="grid3">
            {t.texts.features.map(([title, text], i) => (
              <article className="card" key={title}>
                <span className="ico"><Icon name={t.featureIcons[i] ?? 'check'} /></span>
                <h3>{title}</h3>
                <p className="muted">{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="how">
        <div className="wrap">
          <h2>How it works</h2>
          <p className="lead">{u.summary}</p>
          <div className="grid3">
            {u.copy.steps.map(([title, text], i) => (
              <article className="card" key={title}>
                <span className="step-no">{i + 1}</span>
                <h3>{fill(title)}</h3>
                <p className="muted">{fill(text)}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section band">
        <div className="wrap">
          <h2>{t.texts.video_title}</h2>
          <p className="lead">{t.texts.video_text}</p>
          <div className="grid3">
            {t.texts.videofeatures.map(([title, text], i) => (
              <article className="card" key={title}>
                <span className="ico"><Icon name={t.videoFeatureIcons[i] ?? 'video'} /></span>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
          <div className="cta-row" style={{ marginTop: 32 }}>
            <p style={{ margin: 0 }}>{t.summary}</p>
            <Link discover="none" className="btn" to={cta}>{fill(u.copy.cta)}</Link>
          </div>
        </div>
      </section>
    </Shell>
  );
}
