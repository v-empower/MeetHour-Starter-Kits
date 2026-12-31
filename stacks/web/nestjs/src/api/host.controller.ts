// The host API (contract/kit-api.md "Host endpoints" and "Meeting look and behaviour"): sign in with the host code,
// overview, sessions, admit, join as host, observe silently, contacts, recordings, the webhook test, Meeting settings.
import { Controller, Get, HttpCode, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ConferenceService } from '../kit/conference.service';
import { KitError } from '../kit/errors';
import { KitConfigService } from '../kit/kit-config.service';
import { KitService } from '../kit/kit.service';
import { HostGuard } from './host.guard';
import { body } from './request';

/** Sign-in tries per address and minute (a host code is short; this keeps guessing slow). */
const LOGIN_LIMIT = 30;
const tries = new Map<string, { count: number; until: number }>();

@Controller('api/kit/host')
export class HostAuthController {
  constructor(private readonly kit: KitService, private readonly config: KitConfigService) {}

  /** Sets an httpOnly, SameSite=Lax cookie (12 hours) whose value is a hash of the host code, never the code. */
  @Post('login')
  @HttpCode(200)
  login(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const key = req.ip ?? 'unknown';
    const t = tries.get(key);
    const entry = t && t.until > Date.now() ? t : { count: 0, until: Date.now() + 60_000 };
    if (++entry.count > LOGIN_LIMIT) throw new KitError('too_many', 'Too many tries. Wait a minute and try again.', 429);
    tries.set(key, entry);
    const code = body(req).code;
    if (!this.kit.hostAllowed(typeof code === 'string' || typeof code === 'number' ? String(code) : '', null)) {
      throw new KitError('host_auth', 'That host code is not right.', 401);
    }
    const secure = req.secure || this.config.env.publicUrl.startsWith('https://');
    res.cookie('kit_host', this.kit.hostCookieValue(), { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 12 * 60 * 60 * 1000 });
    return { ok: true };
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('kit_host', { path: '/' });
    return { ok: true };
  }
}

@Controller('api/kit/host')
@UseGuards(HostGuard)
export class HostController {
  constructor(private readonly kit: KitService, private readonly config: KitConfigService, private readonly look: ConferenceService) {}

  @Get('overview')
  overview() {
    return this.kit.overview();
  }

  @Post('sessions')
  createSession(@Req() req: Request) {
    return this.kit.createSession(body(req));
  }

  @Post('bookings/:id/admit')
  @HttpCode(200)
  admit(@Param('id') id: string) {
    return this.kit.admit(id);
  }

  @Post('sessions/:id/join')
  @HttpCode(200)
  join(@Param('id') id: string, @Req() req: Request) {
    return this.kit.hostJoin(id, body(req).name);
  }

  @Post('sessions/:id/observe')
  @HttpCode(200)
  observe(@Param('id') id: string, @Req() req: Request) {
    return this.kit.observe(id, body(req).name);
  }

  @Get('contacts')
  contacts() {
    return this.kit.hostContacts();
  }

  @Get('recordings')
  recordings() {
    return this.kit.hostRecordings();
  }

  /** Posts a signed test event to this server's own receiver (the port it listens on, not the one Docker maps). */
  @Post('webhook-test')
  @HttpCode(200)
  webhookTest(@Req() req: Request) {
    return this.kit.webhookTest(`http://127.0.0.1:${req.socket.localPort}/api/webhooks/meethour`);
  }

  @Get('conference')
  conference() {
    const c = this.config.catalog().conference;
    return { settings: this.look.settings(), toolbar: c.toolbar, configOptions: c.configOptions, mode: this.config.mode() };
  }

  @Post('conference')
  @HttpCode(200)
  saveConference(@Req() req: Request) {
    return { settings: this.look.saveHostChoice(body(req)) };
  }

  @Post('conference/reset')
  @HttpCode(200)
  resetConference() {
    return { settings: this.look.resetHostChoice() };
  }
}
