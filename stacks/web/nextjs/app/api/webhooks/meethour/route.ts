// Meet Hour webhooks (Developers › Webhooks): join_meeting, exit_meeting, save_meeting_recording. The signature
// (X-Signature, HMAC-SHA256 of the raw body) is checked before anything is stored.
import { NextRequest, NextResponse } from 'next/server';
import * as kit from '@/lib/service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const raw = await req.text();
  try {
    return NextResponse.json(kit.receiveWebhook(raw, req.headers.get('x-signature')));
  } catch (e) {
    if (e instanceof kit.KitError) return NextResponse.json({ error: e.code, message: e.message }, { status: e.status });
    throw e;
  }
}
