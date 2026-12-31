// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
// (use cases that sell or take gifts), the theme's two feature sections and "How it works".
import { Link, useLoaderData } from 'react-router';
import * as pages from '../.server/pages';
import Icon from '../components/Icon';
import Shop from '../components/Shop';

export function loader() {
  return pages.home();
}

export default function Home() {
  const d = useLoaderData<typeof loader>();
  const t = d.texts;
  return (
    <>
      <section className="hero" style={{ backgroundImage: `url(${d.photo})` }}>
        <div className="wrap">
          {d.demo ? <span className="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span> : null}
          <div className="kicker">{t.title}</div>
          <h1>{t.text1}</h1>
          <p>{t.text2}</p>
          <div className="actions">
            <Link className="btn" to={d.cta.href}>{`${d.cta.label} →`}</Link>
            <a className="btn secondary" href="#how">How it works</a>
          </div>
        </div>
      </section>

      {d.shop ? <Shop shop={d.shop} /> : null}

      <section className="section surface">
        <div className="wrap">
          <h2>{t.features_title}</h2>
          <p className="lead">{t.features_text}</p>
          <div className="grid3">
            {t.features.map(([title, text], i) => (
              <article className="card" key={title}>
                <Icon svg={d.featureIcons[i]} className="ico" />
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
          <p className="lead">{d.how.summary}</p>
          <div className="grid3">
            {d.how.steps.map(([title, text], i) => (
              <article className="card" key={title}>
                <span className="step-no">{i + 1}</span>
                <h3>{title}</h3>
                <p className="muted">{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section band">
        <div className="wrap">
          <h2>{t.video_title}</h2>
          <p className="lead">{t.video_text}</p>
          <div className="grid3">
            {t.videofeatures.map(([title, text], i) => (
              <article className="card" key={title}>
                <Icon svg={d.videoIcons[i]} className="ico" />
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
          <div className="cta-row" style={{ marginTop: 32 }}>
            <p style={{ margin: 0 }}>{d.summary}</p>
            <Link className="btn" to={d.cta.href}>{d.cta.label}</Link>
          </div>
        </div>
      </section>
    </>
  );
}
