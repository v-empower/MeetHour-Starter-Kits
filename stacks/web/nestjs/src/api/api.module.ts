import { Module } from '@nestjs/common';
import { HostAuthController, HostController } from './host.controller';
import { HostGuard } from './host.guard';
import { KitController } from './kit.controller';
import { WebhooksController } from './webhooks.controller';

@Module({ controllers: [KitController, HostAuthController, HostController, WebhooksController], providers: [HostGuard] })
export class ApiModule {}
