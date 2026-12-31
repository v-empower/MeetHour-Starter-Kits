// Why the meeting could not open, and what to do about it.
export default function JoinProblem({ code, message }: { code?: string; message: string }) {
  const demo = code === 'demo_unavailable';
  return (
    <div className="card" role="alert" style={{ maxWidth: 680 }}>
      <h1 style={{ fontSize: 26 }}>{demo ? 'Demo meetings are not available right now' : code === 'too_early' ? 'It is a little early' : 'The meeting could not open'}</h1>
      <p className="muted">{message}</p>
      {demo ? (
        <p className="muted">Use your own Meet Hour account: put your Client ID, Client Secret, e-mail and password in <code>.env</code> (Meet Hour dashboard › Developers) and restart the app. Everything else in this kit works the same.</p>
      ) : null}
      <a className="btn ghost" href="/">Back to home</a>
    </div>
  );
}
