import { Module } from '@nestjs/common';
import { WordPressModule } from '../wordpress/wordpress.module.js';
import { SyncRepository } from './sync.repository.js';
import { SyncScheduler } from './sync.scheduler.js';
import { SyncService } from './sync.service.js';

@Module({
  imports: [WordPressModule],
  providers: [SyncRepository, SyncService, SyncScheduler],
  exports: [SyncService],
})
export class SyncModule {}
