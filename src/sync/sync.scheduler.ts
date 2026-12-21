import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import type { Env } from '../config/env.js';
import { PACIFIC } from '../common/pacific-time.js';
import { SyncService, type SyncTrigger } from './sync.service.js';

export const SYNC_JOB_NAME = 'trainings-sync';

/**
 * Schedules the sync from validated config (`SYNC_CRON`), and runs one at
 * startup so a fresh deploy isn't empty. Every instance schedules it; the
 * lock in SyncService makes only one run at a time.
 */
@Injectable()
export class SyncScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(SyncScheduler.name);

  constructor(
    private readonly sync: SyncService,
    private readonly registry: SchedulerRegistry,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get('SYNC_ENABLED', { infer: true })) {
      this.logger.log('Sync disabled (SYNC_ENABLED=false)');
      return;
    }
    const cronTime = this.config.get('SYNC_CRON', { infer: true });
    const job = CronJob.from({
      cronTime,
      timeZone: PACIFIC,
      waitForCompletion: true,
      onTick: () => this.trigger('schedule'),
    });
    this.registry.addCronJob(SYNC_JOB_NAME, job);
    job.start();
    this.logger.log(`Sync scheduled: "${cronTime}" (${PACIFIC})`);

    if (this.config.get('SYNC_ON_BOOT', { infer: true })) {
      void this.trigger('boot');
    }
  }

  private async trigger(trigger: SyncTrigger): Promise<void> {
    try {
      await this.sync.run(trigger);
    } catch (error) {
      // Store or database failure: log it and wait for the next tick.
      this.logger.error(
        `Sync (${trigger}) crashed`,
        error instanceof Error ? error.stack : error,
      );
    }
  }
}
