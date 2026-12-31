// The kit API: every /api/kit/* route of contract/kit-api.md (1.1). This file turns the Nitro request into a KitRequest
// for server/utils/router.ts and its answer back into JSON, the HTTP status and the host cookie.
import { env } from '../../utils/kit';
import { handleKit } from '../../utils/router';

export default defineEventHandler(async (event) => {
  const url = getRequestURL(event);
  let body: unknown = {};
  if (event.method !== 'GET' && event.method !== 'HEAD') body = await readBody(event).catch(() => ({}));
  const port = event.node.req.socket?.localPort ?? Number(process.env.PORT || 3000);

  const answer = await handleKit({
    method: event.method,
    path: url.pathname.replace(/^\/api\/kit/, ''),
    query: url.searchParams,
    headers: getRequestHeaders(event),
    cookies: parseCookies(event),
    body: body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {},
    origin: env.publicUrl || url.origin,
    selfUrl: `http://127.0.0.1:${port}`,
    secure: url.protocol === 'https:',
  });

  for (const c of answer.cookies ?? []) {
    if (c.maxAge > 0) setCookie(event, c.name, c.value, { httpOnly: c.httpOnly, sameSite: c.sameSite, path: c.path, secure: c.secure, maxAge: c.maxAge });
    else deleteCookie(event, c.name, { path: c.path });
  }
  setResponseStatus(event, answer.status);
  setResponseHeader(event, 'Cache-Control', 'no-store');
  return answer.body;
});
