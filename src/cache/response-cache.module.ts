import { Module } from '@nestjs/common';
import { CACHE_STORE, RedisCacheStore } from './cache-store.js';
import { ResponseCache } from './response-cache.service.js';

/** One ResponseCache per app: imported by the API (reads) and the sync (invalidation). */
@Module({
  providers: [
    { provide: CACHE_STORE, useClass: RedisCacheStore },
    ResponseCache,
  ],
  exports: [ResponseCache],
})
export class ResponseCacheModule {}
