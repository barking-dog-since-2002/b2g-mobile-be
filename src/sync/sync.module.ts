import { Module } from '@nestjs/common';
import { ResponseCacheModule } from '../cache/response-cache.module.js';
import { WordPressModule } from '../wordpress/wordpress.module.js';
import { SyncRepository } from './sync.repository.js';
import { SyncScheduler } from './sync.scheduler.js';
import { SyncService } from './sync.service.js';

@Module({
  imports: [WordPressModule, ResponseCacheModule],
  providers: [SyncRepository, SyncService, SyncScheduler],
  exports: [SyncService],
})
export class SyncModule {}
