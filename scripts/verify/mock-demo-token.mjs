// Verification only: stands in for the portal demo token endpoint so a kit's whole join can be tried without the
// portal (node scripts/verify/mock-demo-token.mjs [port], then MEETHOUR_DEMO_TOKEN_URL=http://localhost:<port>). It answers
// like the portal would, with no JWT (an open test room on meethour.io), so the SDK pre-join screen opens.
import { createServer } from 'node:http';
const port = Number(process.argv[2] || 3399);
createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    let j = {};
    try { j = JSON.parse(body || '{}'); } catch {}
    const room = j.meeting_id || `KitTest${Date.now().toString(36)}`;
    console.log(new Date().toISOString(), req.method, req.url, j.role, j.name, '->', room);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, meeting_id: room, passcode: '', jwt: '', domain: 'meethour.io', api_key: null,
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(), starts_at: new Date().toISOString() }));
  });
}).listen(port, () => console.log('mock demo token on', port));
