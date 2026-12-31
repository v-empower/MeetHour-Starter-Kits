import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ApiModule } from './api/api.module';
import { KitErrorsFilter } from './errors.filter';
import { KitModule } from './kit/kit.module';
import { PagesModule } from './pages/pages.module';

@Module({
  imports: [KitModule, ApiModule, PagesModule],
  providers: [{ provide: APP_FILTER, useClass: KitErrorsFilter }],
})
export class AppModule {}
