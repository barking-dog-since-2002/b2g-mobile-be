import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { LocksModule } from '@nestjs/locks';
import { createObserveModule } from '@nestjs/observe';
import { ResilienceModule } from '@nestjs/resilience';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from './auth/auth.module.js';
import { envSchema } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { LegalModule } from './legal/legal.module.js';
import { MeModule } from './me/me.module.js';
import { SyncModule } from './sync/sync.module.js';
import { TrainingsModule } from './trainings/trainings.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'b2g-mobile-be',
    }),
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    ScheduleModule.forRoot(),
    LocksModule.forRoot(),
    ResilienceModule.forRoot(),
    DatabaseModule,
    // Every route needs sign-in unless marked @Public().
    AuthModule,
    SyncModule,
    TrainingsModule,
    MeModule,
    LegalModule,
  ],
})
export class AppModule {}
