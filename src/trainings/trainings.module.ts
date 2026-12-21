import { Module } from '@nestjs/common';
import { ResponseCacheModule } from '../cache/response-cache.module.js';
import { TrainingsController } from './trainings.controller.js';
import { TrainingsRepository } from './trainings.repository.js';
import { TrainingsService } from './trainings.service.js';

/** The mobile trainings API. Must not import WordPressModule. */
@Module({
  imports: [ResponseCacheModule],
  controllers: [TrainingsController],
  providers: [TrainingsRepository, TrainingsService],
})
export class TrainingsModule {}
