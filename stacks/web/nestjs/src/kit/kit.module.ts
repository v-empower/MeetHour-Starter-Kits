// The kit's services: configuration, store, Meet Hour and Stripe clients, meeting look, and the kit API logic.
import { Global, Module } from '@nestjs/common';
import { ConferenceService } from './conference.service';
import { fetchProvider } from './http';
import { KitConfigService } from './kit-config.service';
import { KitService } from './kit.service';
import { MeetHourService } from './meethour.service';
import { StoreService } from './store.service';
import { StripeService } from './stripe.service';

const services = [KitConfigService, StoreService, ConferenceService, MeetHourService, StripeService, KitService];

@Global()
@Module({ providers: [fetchProvider, ...services], exports: [fetchProvider, ...services] })
export class KitModule {}
