// Verification only: stands in for the portal demo token endpoint so a kit's whole flow can be tested without the
// portal (node scripts/verify/mock-demo-token.mjs [port], then MEETHOUR_DEMO_TOKEN_URL=http://localhost:<port>).
// It answers like the portal: a meeting id per demo meeting (kept while it is valid, shared by host and guests) and a
// JWT shaped like Meet Hour's (context.user.moderator, moderator, room) for the role asked: host → moderator, guest →
// participant. The token is signed with a stand-in key, so meethour.io does NOT accept it and its rooms do not exist:
// use the real demo endpoint (the portal's /api/v1.2/starter-kits/demo/token) to reach a real meeting.
import { createServer } from 'node:http';
import { createHmac, randomBytes } from 'node:crypto';

const port = Number(process.argv[2] || 3399);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(payload) {
  const head = b64({ alg: 'HS256', typ: 'JWT' });
  const body = b64(payload);
  return `${head}.${body}.${createHmac('sha256', 'stand-in-not-a-meet-hour-key').update(`${head}.${body}`).digest('base64url')}`;
}
const meetings = new Map(); // meeting_id → expires (ms)

createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    let j = {};
    try { j = JSON.parse(body || '{}'); } catch {}
    const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (j.meeting_id && !(meetings.get(j.meeting_id) > Date.now())) return send(404, { success: false, reason: 'unknown_meeting', message: 'This demo meeting has ended.' });
    const room = j.meeting_id || `KitTest${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
    const expires = meetings.get(room) ?? Date.now() + 10 * 60_000;
    meetings.set(room, expires);
    const moderator = j.role === 'host';
    const name = String(j.name ?? (moderator ? 'Host' : 'Guest')).slice(0, 60);
    const token = jwt({
      context: { user: { id: `demo-${moderator ? 'host' : 'guest'}-${randomBytes(3).toString('hex')}`, name, email: '', avatar: '', moderator } },
      aud: 'meethour.io', iss: 'starter-kits-stand-in', sub: 'meethour', room, moderator, exp: Math.floor(expires / 1000),
    });
    console.log(new Date().toISOString(), req.method, req.url, j.role, name, '->', room, moderator ? 'moderator' : 'participant');
    send(200, { success: true, meeting_id: room, passcode: '', jwt: token, domain: 'meethour.io', api_key: null, stand_in: true,
      expires_at: new Date(expires).toISOString(), starts_at: new Date().toISOString() });
  });
}).listen(port, () => console.log('demo token stand-in on', port, '(tokens are not valid on meethour.io)'));
