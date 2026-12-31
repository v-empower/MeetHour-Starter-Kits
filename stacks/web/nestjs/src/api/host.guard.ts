// Host endpoints need the host code: the kit_host cookie set by POST /api/kit/host/login (web) or X-Host-Code (mobile).
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { KitError } from '../kit/errors';
import { KitService } from '../kit/kit.service';
import { cookie } from './request';

@Injectable()
export class HostGuard implements CanActivate {
  constructor(private readonly kit: KitService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (this.kit.hostAllowed(req.get('x-host-code'), cookie(req, 'kit_host'))) return true;
    throw new KitError('host_auth', 'Sign in with the host code.', 401);
  }
}
