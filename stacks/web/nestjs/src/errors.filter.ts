// Every error as the contract's { error, message } under /api (kit errors, Meet Hour and Stripe failures, unknown
// routes, a body that is not JSON), and the themed 404 page for unknown pages.
import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { KitError } from './kit/errors';
import { KitConfigService } from './kit/kit-config.service';
import { MeetHourError } from './kit/meethour.service';
import { StripeError } from './kit/stripe.service';
import { PagesService } from './pages/pages.service';

const CODES: Record<number, string> = { 400: 'invalid', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 405: 'method_not_allowed', 413: 'too_large', 415: 'invalid', 429: 'too_many' };

@Catch()
export class KitErrorsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Kit');

  constructor(private readonly kit: KitConfigService, private readonly pages: PagesService) {}

  catch(e: unknown, host: ArgumentsHost): void {
    const req = host.switchToHttp().getRequest<Request>();
    const res = host.switchToHttp().getResponse<Response>();
    const [status, body] = this.answer(e);
    if (res.headersSent) return;
    if (!req.path.startsWith('/api/') && req.method === 'GET') {
      if (status === 404) return res.status(404).render('404', this.pages.notFound());
      if (status >= 500) this.logger.error(e instanceof Error ? e.stack ?? e.message : String(e));
      res.status(status).type('text/plain').send(String(body.message));
      return;
    }
    res.status(status).set('Cache-Control', 'no-store').json(body);
  }

  private answer(e: unknown): [number, Record<string, unknown>] {
    if (e instanceof KitError) return [e.status, { error: e.code, message: e.message, ...e.extra }];
    if (e instanceof MeetHourError) {
      const live = this.kit.mode() === 'live';
      if (live && e.planMissing) {
        const plan = String(this.kit.useCase().plan || 'developer');
        return [402, { error: 'plan_required', plan, message: `This needs the Meet Hour ${plan.charAt(0).toUpperCase()}${plan.slice(1)} plan.` }];
      }
      return live ? [502, { error: 'meethour', message: e.message, code: e.code ?? null }] : [503, { error: 'demo_unavailable', message: e.message, code: e.code ?? null }];
    }
    if (e instanceof StripeError) return [502, { error: 'payment_provider', message: e.message }];
    if (e instanceof HttpException) {
      const status = e.getStatus();
      if (status === 404) return [404, { error: 'not_found', message: 'No such kit API route.' }];
      // Express's JSON parser: the body is not JSON.
      if (status === 400) return [422, { error: 'invalid', message: 'The request body is not valid JSON.' }];
      return [status, { error: CODES[status] ?? 'error', message: e.message }];
    }
    const s = Number((e as { status?: number })?.status);
    if (s >= 400 && s < 500) return [s, { error: CODES[s] ?? 'invalid', message: s === 413 ? 'The request body is too large.' : 'The request could not be read.' }];
    this.logger.error(e instanceof Error ? e.stack ?? e.message : String(e));
    return [500, { error: 'server', message: 'Something went wrong. Please try again.' }];
  }
}
